import { mat3, mat4, quat, quat2, vec3 } from "gl-matrix";
import { createMesh, createPlane, createProgram, createShader, createSphere, type MyMesh } from "./webgl2/utils";
import GUI from "three/examples/jsm/libs/lil-gui.module.min.js";

const canvas = document.querySelector("#canvas") as HTMLCanvasElement;
canvas.style.width = "100vw";
canvas.style.height = "100vh";
canvas.style.display = "block";
const gl = canvas.getContext("webgl2", {
    depth: true,
    antialias: true,
})!;
const { width, height } = canvas.getBoundingClientRect()
canvas.width = width
canvas.height = height
gl.viewport(0, 0, width, height)
gl.enable(gl.DEPTH_TEST)

if (!gl) {
    throw new Error("WebGL2 is not supported.");
}

const shadowProgram = createProgram(gl)
const shadowVs = `#version 300 es
layout(location=0) in vec3 pos;
uniform mat4 lightMVP;
void main(){
    gl_Position=lightMVP*vec4(pos,1);
}
`
const shadowFs = `#version 300 es
precision mediump float;
void main(){
}
`
const shadowVsShader = createShader(gl, gl.VERTEX_SHADER, shadowVs)
const shadowFsShader = createShader(gl, gl.FRAGMENT_SHADER, shadowFs)
gl.attachShader(shadowProgram, shadowVsShader)
gl.attachShader(shadowProgram, shadowFsShader)
gl.linkProgram(shadowProgram)
gl.useProgram(shadowProgram)


const lightMVPLoc = gl.getUniformLocation(shadowProgram, "lightMVP")

const sphere = createSphere(0.5, 30, 30)
const plane = createPlane(10)

const sphereVo = createMesh(gl, sphere.vertices, sphere.indices)
const planeVO = createMesh(gl, plane.vertices, plane.indices)

let lightPos: vec3 = [3, 3, 3]
const m4: mat4 = mat4.create()
const lookTarget = [0, 0, 0]
const upDir = [0, 1, 0]
const lightViewMatrix = mat4.lookAt(m4, lightPos, lookTarget, upDir)

const projectionMatrix = mat4.create()
const aspect = width / height
mat4.perspective(projectionMatrix, Math.PI / 3, aspect, 1, 20)
const sphereModelMatrix = mat4.translate(mat4.create(), mat4.create(), [0, 0.5, 0])

let lightPV = mat4.multiply(mat4.create(), projectionMatrix, lightViewMatrix)
let sphereLightMVP = mat4.multiply(mat4.create(), lightPV, sphereModelMatrix)
const planeModelMatrix = mat4.translate(mat4.create(), mat4.create(), [0, 0, 0])
let planeLightMVP = mat4.multiply(mat4.create(), lightPV, planeModelMatrix)
gl.uniformMatrix4fv(lightMVPLoc, false, sphereLightMVP)

gl.clearColor(0, 0, 0, 1)
gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)

function drawShadowPass(mesh: MyMesh, matrix: mat4) {
    gl.useProgram(shadowProgram)

    gl.bindVertexArray(mesh.vao)
    gl.uniformMatrix4fv(lightMVPLoc, false, matrix)

    gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0)
    gl.bindVertexArray(null)
}

const depthTex = gl.createTexture()
const shadowSize = 512
gl.bindTexture(gl.TEXTURE_2D, depthTex)
gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, shadowSize, shadowSize, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null)
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

const shadowFbo = gl.createFramebuffer()
gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo)
gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depthTex, 0)


const mainVs = `#version 300 es
layout(location=0) in vec3 pos;
layout(location=1) in vec3 aNormal;

uniform mat4 uProjView;
uniform mat4 uModel;
uniform mat4 uLightMVP;
uniform mat3 uNormalMat;

out vec4 vLightClipPos;
out vec3 vNormal;
out vec3 vWorldPos;

void main(){
    vec4 worldPos=uModel*vec4(pos,1);
    vWorldPos=worldPos.xyz;
    vNormal=normalize(uNormalMat*aNormal);
    vLightClipPos=uLightMVP*vec4(pos,1);
    gl_Position=uProjView*worldPos;
}
`
const mainFs = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
const float PI=3.14159265359;

in vec4 vLightClipPos;
in vec3 vNormal;
in vec3 vWorldPos;

uniform vec3 uColor;
uniform vec3 uLightPos;
uniform vec3 uCameraPos;
uniform vec2 uShadowMapSize;
uniform bool uShadowEnabled;
uniform float uBias;
uniform float uPcfRadius;
uniform float uShadowRadius;
uniform float uSpecular;
uniform bool uVogelShadowEnabled;
uniform sampler2D uShadowMap;
uniform sampler2DShadow uShadow2DMap;

out vec4 fragColor;

float shadowPCF(vec4 lightClipPos,vec3 normal,vec3 lightDir){
    
    vec3 ndc=lightClipPos.xyz/lightClipPos.w;
    vec3 proj=ndc*0.5+0.5;
    if(proj.x>1.||proj.x<0.||proj.y>1.||proj.y<0.||proj.z>1.){
        return 1.;
    }
    // float bias=0.001;
    // float bias = max(0.002 * (1.0 - dot(normal, lightDir)), 0.0007);
    float bias=uBias;

    vec2 texel=1./uShadowMapSize;
    float lit=0.;

    for(int x=-1;x<=1;x++){
        for(int y=-1;y<=1;y++){
            vec2 uv=proj.xy+vec2(float(x),float(y))*texel*uPcfRadius;
            float depth=texture(uShadowMap,uv).r;
            lit+=(proj.z-bias<=depth)?1.:0.; 
        }
    }
    return lit/9.;
}
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vogelShadowPCF(){
    vec3 ndc=(vLightClipPos.xyz/vLightClipPos.w)*0.5+0.5;
    if(ndc.x>1.||ndc.x<0.||ndc.y>1.||ndc.y<0.||ndc.z>1.||ndc.z<0.){
        return 1.;
    }
    vec2 texel=1./uShadowMapSize;
    float depth=0.;
    float phi=hash12(gl_FragCoord.xy)*2.*PI;
    for(int i=0;i<16;i++){
        float angle=float(i)*2.399996323+phi;
        float r=sqrt((float(i)+0.5)/16.);
        vec2 dir=vec2(cos(angle),sin(angle));
        vec2 uv=ndc.xy+r*dir*texel*uPcfRadius*2.;
        float texDep=texture(uShadowMap,uv).r;
        depth+=(ndc.z-uBias<=texDep)?1.:0.;
    }    
    return depth/16.;
}
float hardwarePCF(){
    vec3 ndc=(vLightClipPos.xyz/vLightClipPos.w)*0.5+0.5;
    if(ndc.x>1.||ndc.x<0.||ndc.y>1.||ndc.y<0.||ndc.z>1.||ndc.z<0.){
        return 1.;
    }
    vec2 texel = 1.0 / uShadowMapSize;
    float sum = 0.0;
    vec2 uv=ndc.xy;
    float radius=uShadowRadius;
    float bias=uBias;
    float ref=ndc.z-uBias;
    sum += texture(uShadow2DMap, vec3(uv + vec2(-1.0, -1.0) * texel * radius, ref));
    sum += texture(uShadow2DMap, vec3(uv + vec2( 1.0, -1.0) * texel * radius, ref));
    sum += texture(uShadow2DMap, vec3(uv + vec2(-1.0,  1.0) * texel * radius, ref));
    sum += texture(uShadow2DMap, vec3(uv + vec2( 1.0,  1.0) * texel * radius, ref));
    return sum * 0.25;
}


void main(){
    vec3 n=normalize(vNormal);
    vec3 lightDir=normalize(uLightPos-vWorldPos);
    vec3 viewDir=normalize(uCameraPos-vWorldPos);
    vec3 hal=normalize(lightDir+viewDir);

    vec3 skyCol    = vec3(0.35, 0.45, 0.65);
    vec3 groundCol = vec3(0.12, 0.10, 0.08);
    vec3 ambientCol = mix(groundCol, skyCol, n.y * 0.5 + 0.5);
    float ambient = 0.25;

    float shadow=0.;
    if(!uShadowEnabled){
        shadow=1.;
    }else if(uVogelShadowEnabled){
        shadow=vogelShadowPCF();
    }else{
        shadow=hardwarePCF();
    }
    float diffuse=max(dot(n,lightDir),0.)*shadow;
    float specular=pow(max(dot(n,hal),0.),uSpecular)*shadow;
    
    fragColor=vec4(uColor*(ambient* ambientCol+diffuse+specular),1);
}
`
const mainProgram = createProgram(gl)
const mainVsShader = createShader(gl, gl.VERTEX_SHADER, mainVs)
const mainFsShader = createShader(gl, gl.FRAGMENT_SHADER, mainFs)

gl.attachShader(mainProgram, mainVsShader)
gl.attachShader(mainProgram, mainFsShader)
gl.linkProgram(mainProgram)
gl.useProgram(mainProgram)


const uProjViewLoc = gl.getUniformLocation(mainProgram, "uProjView")
const uModelLoc = gl.getUniformLocation(mainProgram, "uModel")
const uLightMVPLoc = gl.getUniformLocation(mainProgram, "uLightMVP")
const uNormalMatLoc = gl.getUniformLocation(mainProgram, "uNormalMat")
const uColorLoc = gl.getUniformLocation(mainProgram, "uColor")
const uLightPosLoc = gl.getUniformLocation(mainProgram, "uLightPos")
const uCameraPosLoc = gl.getUniformLocation(mainProgram, "uCameraPos")
const uShadowMapLoc = gl.getUniformLocation(mainProgram, "uShadowMap")
const uShadowMapSizeLoc = gl.getUniformLocation(mainProgram, "uShadowMapSize")
const uShadowEnabledLoc = gl.getUniformLocation(mainProgram, "uShadowEnabled")
const uPcfRadiusLoc = gl.getUniformLocation(mainProgram, "uPcfRadius")
const uShadowRadiusLoc = gl.getUniformLocation(mainProgram, "uShadowRadius")
const uBiasLoc = gl.getUniformLocation(mainProgram, "uBias")
const uSpecularLoc = gl.getUniformLocation(mainProgram, "uSpecular")
const uVogelShadowEnabledLoc = gl.getUniformLocation(mainProgram, "uVogelShadowEnabled")

const rawSampler = gl.createSampler()
const compareSampler = gl.createSampler()
if (!rawSampler || !compareSampler) {
    throw new Error("创建 shadow sampler 失败")
}

gl.samplerParameteri(rawSampler, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
gl.samplerParameteri(rawSampler, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
gl.samplerParameteri(rawSampler, gl.TEXTURE_COMPARE_MODE, gl.NONE)

gl.samplerParameteri(compareSampler, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
gl.samplerParameteri(compareSampler, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
gl.samplerParameteri(compareSampler, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE)
gl.samplerParameteri(compareSampler, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL)

for (const sampler of [rawSampler, compareSampler]) {
    gl.samplerParameteri(sampler, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.samplerParameteri(sampler, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
}

const uShadow2DMapLoc = gl.getUniformLocation(mainProgram, "uShadow2DMap")
gl.uniform1i(uShadowMapLoc, 0)
gl.uniform1i(uShadow2DMapLoc, 1)

let cameraPos = vec3.fromValues(0, 2, 4)

gl.uniform2fv(uShadowMapSizeLoc, [shadowSize, shadowSize])
gl.uniform3fv(uCameraPosLoc, cameraPos)
gl.uniform3fv(uLightPosLoc, lightPos)
gl.uniform3fv(uColorLoc, [0, 1, 0])



const cameraProj = mat4.perspective(mat4.create(), Math.PI / 3, aspect, 1, 20)
const cameraView = mat4.lookAt(mat4.create(), cameraPos, lookTarget, upDir)
const viewMatrix = cameraView
const projView = mat4.multiply(mat4.create(), cameraProj, viewMatrix!)
gl.uniformMatrix4fv(uProjViewLoc, false, projView)
gl.uniformMatrix4fv(uModelLoc, false, sphereModelMatrix)
const normalMatrix = mat3.fromMat4(mat3.create(), mat4.transpose(mat4.create(), mat4.invert(mat4.create(), sphereModelMatrix)!))
gl.uniformMatrix3fv(uNormalMatLoc, false, normalMatrix)

gl.activeTexture(gl.TEXTURE0)
gl.bindTexture(gl.TEXTURE_2D, depthTex)
gl.uniform1i(uShadowMapLoc, 0)

gl.bindFramebuffer(gl.FRAMEBUFFER, null)
gl.drawBuffers([gl.BACK]);
gl.viewport(0, 0, canvas.width, canvas.height)

gl.bindVertexArray(sphereVo.vao)
gl.drawElements(gl.TRIANGLES, sphereVo.count, gl.UNSIGNED_SHORT, 0)

gl.bindVertexArray(planeVO.vao)
gl.uniformMatrix4fv(uModelLoc, false, planeModelMatrix)
const planeNormalMat = mat3.fromMat4(mat3.create(), mat4.transpose(mat4.create(), mat4.invert(mat4.create(), planeModelMatrix)!))
gl.uniformMatrix3fv(uNormalMatLoc, false, planeNormalMat)

const gui = new GUI({
    autoPlace: true,
})
const obj = {
    bias: 0.001,
    shadowSize: 512,
    lightAngle: 0,
    pcfRadius: 1,
    shadowEnabled: true,
    specular: 32,
    uVogelShadowEnabled: true,
    uShadowRadius: 0
}
gui.add(obj, 'shadowEnabled', [true, false])
gui.add(obj, 'bias', 0, 0.3, 0.0001)
gui.add(obj, 'shadowSize', [512, 1024, 2048])
gui.add(obj, 'lightAngle', 0, Math.PI * 2, 0.1)
gui.add(obj, 'pcfRadius', [0, 1, 2])
gui.add(obj, 'specular', 0, 64)
gui.add(obj, 'uShadowRadius', 0, 2, 0.001)
gui.add(obj, 'uVogelShadowEnabled', [true, false])

function computeLightPV() {
    const r = Math.sqrt(3 ** 2)
    const x = r * Math.sin(obj.lightAngle)
    const z = r * Math.cos(obj.lightAngle)
    lightPos = vec3.fromValues(x, 3, z)
    const lightViewMatrix = mat4.lookAt(m4, lightPos, lookTarget, upDir)
    lightPV = mat4.multiply(mat4.create(), projectionMatrix, lightViewMatrix)
}

let lastShadowSize = -1
function ensureShadowTexture(size: number) {
    if (size === lastShadowSize) return
    gl.bindTexture(gl.TEXTURE_2D, depthTex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, size, size, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null)
    lastShadowSize = size
}

const shadowMapVs = `#version 300 es
void main(){
    gl_Position=vec4(
        float(gl_VertexID&1)*2.-1.,
        float(gl_VertexID>>1)*2.-1.,
        0,1
    );
}
`
const shadowMapFs = `#version 300 es
precision mediump float;
uniform sampler2D uDepthMap;
uniform vec2 uViewportOffset;

out vec4 fragColor;
void main(){
    vec2 uv=(gl_FragCoord.xy-uViewportOffset)/256.;
    float d=texture(uDepthMap,uv).r;
    d = pow(d, 4.0);
    fragColor=vec4(vec3(d),1);
}
`
const shadowMapProgram = gl.createProgram()
const shadowMapVsShader = createShader(gl, gl.VERTEX_SHADER, shadowMapVs)
const shadowMapFsShader = createShader(gl, gl.FRAGMENT_SHADER, shadowMapFs)
gl.attachShader(shadowMapProgram, shadowMapVsShader)
gl.attachShader(shadowMapProgram, shadowMapFsShader)
gl.linkProgram(shadowMapProgram)
gl.useProgram(shadowMapProgram)
const uDepthMapLoc = gl.getUniformLocation(shadowMapProgram, "uDepthMap")
const uViewportOffsetLoc = gl.getUniformLocation(shadowMapProgram, "uViewportOffset")
function renderShadowMap() {
    const width = 256
    const x = canvas.width - width
    const y = 0
    gl.viewport(x, y, 256, 256)
    gl.useProgram(shadowMapProgram)
    gl.uniform2fv(uViewportOffsetLoc, [x, y])
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, depthTex)
    gl.uniform1i(uDepthMapLoc, 0)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
}


function render() {
    gl.clearColor(0, 0, 0, 1)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo)
    gl.clear(gl.DEPTH_BUFFER_BIT)
    gl.drawBuffers([gl.NONE])
    gl.readBuffer(gl.NONE)

    const shadowSize = obj.shadowSize
    gl.viewport(0, 0, shadowSize, shadowSize);
    gl.clearDepth(1.0);
    gl.useProgram(shadowProgram)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, depthTex)
    ensureShadowTexture(shadowSize)

    computeLightPV()
    sphereLightMVP = mat4.multiply(mat4.create(), lightPV, sphereModelMatrix)
    drawShadowPass(sphereVo, sphereLightMVP)

    planeLightMVP = mat4.multiply(mat4.create(), lightPV, planeModelMatrix)
    drawShadowPass(planeVO, planeLightMVP)

    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.useProgram(mainProgram)

    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, depthTex)
    gl.bindSampler(0, rawSampler)

    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, depthTex)
    gl.bindSampler(1, compareSampler)

    gl.uniform1i(uVogelShadowEnabledLoc, obj.uVogelShadowEnabled ? 1 : 0)
    gl.drawBuffers([gl.BACK]);
    gl.viewport(0, 0, canvas.width, canvas.height)

    gl.uniform1i(uShadowEnabledLoc, obj.shadowEnabled ? 1 : 0)
    gl.uniform2fv(uShadowMapSizeLoc, [shadowSize, shadowSize])
    gl.uniform1f(uPcfRadiusLoc, obj.pcfRadius)
    gl.uniform1f(uShadowRadiusLoc, obj.uShadowRadius)
    gl.uniform1f(uBiasLoc, obj.bias)

    gl.uniform3fv(uCameraPosLoc, cameraPos)
    gl.uniform3fv(uColorLoc, [0.9, 0.4, 0.2])   // 球
    gl.uniform3fv(uLightPosLoc, lightPos)

    gl.bindVertexArray(sphereVo.vao)
    gl.uniformMatrix4fv(uModelLoc, false, sphereModelMatrix)
    gl.uniformMatrix4fv(uLightMVPLoc, false, sphereLightMVP)
    gl.uniform1f(uSpecularLoc, obj.specular)
    gl.drawElements(gl.TRIANGLES, sphereVo.count, gl.UNSIGNED_SHORT, 0)

    gl.bindVertexArray(planeVO.vao)
    gl.uniformMatrix4fv(uLightMVPLoc, false, planeLightMVP)
    gl.uniform1f(uSpecularLoc, 0)
    gl.uniformMatrix4fv(uModelLoc, false, planeModelMatrix)
    gl.uniform3fv(uColorLoc, [0.45, 0.45, 0.45]) // 地面
    gl.drawElements(gl.TRIANGLES, planeVO.count, gl.UNSIGNED_SHORT, 0)

    renderShadowMap()

    gl.bindTexture(gl.TEXTURE_2D, null)
    gl.bindVertexArray(null)


    requestAnimationFrame(render)
}
render()

