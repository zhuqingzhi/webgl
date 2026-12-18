import { vec3 } from "gl-matrix"
import type { Mesh, Object3D } from "./Object3D"
import type { CubeTexture } from "./Textures"
import { CompositeMaterial, Material, PostProcessMaterial } from "./Materials"
import { CubeRenderTarget, RenderTarget } from "./RenderTarget"
import { EFFECT_MAP } from "./Constants"
import { shBasis } from "../S9/SH"

export function createShader(gl: WebGL2RenderingContext, source: string, type: WebGLRenderingContextBase['VERTEX_SHADER'] | WebGLRenderingContextBase['FRAGMENT_SHADER']) {
    const shader = gl.createShader(type)
    const shaderType = type === gl.VERTEX_SHADER ? '顶点着色器' : "片元着色器"
    if (!shader) throw new Error(shaderType + "创建失败")
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        throw new Error(shaderType + "编译失败:" + gl.getShaderInfoLog(shader))
    }
    return shader
}
export function createSphere(radius: number, divideByYAxis: number, divideByCircle: number) {
    let yUnitAngle = Math.PI / divideByYAxis;
    let circleUnitAngle = (Math.PI * 2) / divideByCircle;
    let positions = [];
    let normals = [];
    let uv = []
    for (let i = 0; i <= divideByYAxis; i++) {
        let unitY = Math.cos(yUnitAngle * i);
        let yValue = radius * unitY;

        for (let j = 0; j <= divideByCircle; j++) {
            let unitX = Math.sin(yUnitAngle * i) * Math.cos(circleUnitAngle * j);
            let unitZ = Math.sin(yUnitAngle * i) * Math.sin(circleUnitAngle * j);
            let xValue = radius * unitX;
            let zValue = radius * unitZ;
            positions.push(xValue, yValue, zValue);
            normals.push(unitX, unitY, unitZ);
            uv.push(j / divideByCircle, i / divideByYAxis)
        }
    }

    let indices = [];
    let circleCount = divideByCircle + 1;
    for (let j = 0; j < divideByCircle; j++) {
        for (let i = 0; i < divideByYAxis; i++) {
            indices.push(i * circleCount + j);
            indices.push(i * circleCount + j + 1);
            indices.push((i + 1) * circleCount + j);

            indices.push((i + 1) * circleCount + j);
            indices.push(i * circleCount + j + 1);
            indices.push((i + 1) * circleCount + j + 1);
        }
    }
    return {
        positions: new Float32Array(positions),
        indices: new Uint16Array(indices),
        normals: new Float32Array(normals),
        uv: new Float32Array(uv)
    };
}
export function createWavePlane(
    width = 1,
    height = 1,
    segX = 100,
    segY = 100,
    freq = 5,
) {
    const plane = createPlane(width, height, segX, segY)
    const amplitude = 0.02
    const w = 2 * Math.PI * freq

    for (let i = 0; i < plane.positions.length / 3; i++) {
        const u = plane.uv[i * 2]
        const v = plane.uv[i * 2 + 1]

        // z = amplitude * (sin(wu) + cos(wv))
        plane.positions[i * 3 + 2] =
            amplitude * (Math.sin(w * u) + Math.cos(w * v))

        const nx = -amplitude * w * Math.cos(w * u) / width
        const ny = amplitude * w * Math.sin(w * v) / height
        const length = Math.hypot(nx, ny, 1)

        plane.normals[i * 3] = nx / length
        plane.normals[i * 3 + 1] = ny / length
        plane.normals[i * 3 + 2] = 1 / length
    }

    return plane
}

export function isMesh(mesh: Object3D): mesh is Mesh {
    return mesh.type === 'Mesh'
}
function srgbToLinear(c: number): number {
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

export function colorToLinear(color: ArrayLike<number>): vec3 {
    return vec3.fromValues(
        srgbToLinear(color[0]),
        srgbToLinear(color[1]),
        srgbToLinear(color[2]),
    )
}

export function createCheckerCanvas(size = 512, cells = 8): HTMLCanvasElement {
    const c = document.createElement('canvas')
    c.width = c.height = size
    const ctx = c.getContext('2d')!
    const cell = size / cells
    for (let y = 0; y < cells; y++) {
        for (let x = 0; x < cells; x++) {
            ctx.fillStyle = (x + y) % 2 === 0 ? '#ffffff' : '#000000'
            ctx.fillRect(x * cell, y * cell, cell, cell)
        }
    }
    return c
}
export function createWhiteCanvas(size = 512, color = "#808080"): HTMLCanvasElement {
    const c = document.createElement('canvas')
    c.width = c.height = size
    const ctx = c.getContext('2d')!
    ctx.fillStyle = color
    ctx.fillRect(0, 0, size, size)
    return c
}

export function createPlane(
    width = 1,
    height = 1,
    segX = 1,
    segY = 1
) {
    if (segX < 1 || segY < 1) {
        throw new Error("segX 和 segY 必须 >= 1")
    }

    const positions: number[] = []
    const normals: number[] = []
    const uv: number[] = []
    const indices: number[] = []

    const halfW = width * 0.5
    const halfH = height * 0.5

    // 顶点：按行列生成
    for (let y = 0; y <= segY; y++) {
        const v = y / segY
        const py = v * height - halfH

        for (let x = 0; x <= segX; x++) {
            const u = x / segX
            const px = u * width - halfW

            // XZ 平面，Y=0
            positions.push(px, py, 0)
            normals.push(0, 0, 1)
            uv.push(u, v)
        }
    }

    // 索引：每个网格两个三角形
    const row = segX + 1
    for (let y = 0; y < segY; y++) {
        for (let x = 0; x < segX; x++) {
            const a = y * row + x
            const b = a + 1
            const c = a + row
            const d = c + 1

            indices.push(a, b, c)
            indices.push(c, b, d)
        }
    }

    return {
        positions: new Float32Array(positions),
        indices: new Uint16Array(indices),
        normals: new Float32Array(normals),
        uv: new Float32Array(uv)
    }
}

export function computeTangents(
    positions: Float32Array,
    normals: Float32Array,
    uvs: Float32Array,
    indices: Uint16Array
): Float32Array {
    const vertexCount = positions.length / 3
    const tan1 = new Float32Array(vertexCount * 3)   // 累加器
    const tan2 = new Float32Array(vertexCount * 3)

    for (let i = 0; i < indices.length; i += 3) {
        const i0 = indices[i], i1 = indices[i + 1], i2 = indices[i + 2]

        const x1 = positions[i1 * 3] - positions[i0 * 3]
        const y1 = positions[i1 * 3 + 1] - positions[i0 * 3 + 1]
        const z1 = positions[i1 * 3 + 2] - positions[i0 * 3 + 2]
        const x2 = positions[i2 * 3] - positions[i0 * 3]
        const y2 = positions[i2 * 3 + 1] - positions[i0 * 3 + 1]
        const z2 = positions[i2 * 3 + 2] - positions[i0 * 3 + 2]

        const s1 = uvs[i1 * 2] - uvs[i0 * 2]
        const t1 = uvs[i1 * 2 + 1] - uvs[i0 * 2 + 1]
        const s2 = uvs[i2 * 2] - uvs[i0 * 2]
        const t2 = uvs[i2 * 2 + 1] - uvs[i0 * 2 + 1]

        const det = s1 * t2 - s2 * t1
        if (Math.abs(det) < 1e-8) continue          // UV 退化的三角形，跳过
        const r = 1 / det

        const sdirX = (x1 * t2 - x2 * t1) * r
        const sdirY = (y1 * t2 - y2 * t1) * r
        const sdirZ = (z1 * t2 - z2 * t1) * r
        const tdirX = (x2 * s1 - x1 * s2) * r
        const tdirY = (y2 * s1 - y1 * s2) * r
        const tdirZ = (z2 * s1 - z1 * s2) * r

        for (const j of [i0, i1, i2]) {
            tan1[j * 3] += sdirX
            tan1[j * 3 + 1] += sdirY
            tan1[j * 3 + 2] += sdirZ
            tan2[j * 3] += tdirX
            tan2[j * 3 + 1] += tdirY
            tan2[j * 3 + 2] += tdirZ
        }
    }

    // Gram-Schmidt 正交化：T 减去它在 N 上的投影
    const tangents = new Float32Array(vertexCount * 3)
    for (let i = 0; i < vertexCount; i++) {
        const nx = normals[i * 3], ny = normals[i * 3 + 1], nz = normals[i * 3 + 2]
        let tx = tan1[i * 3], ty = tan1[i * 3 + 1], tz = tan1[i * 3 + 2]

        const d = nx * tx + ny * ty + nz * tz
        tx -= nx * d; ty -= ny * d; tz -= nz * d

        const len = Math.hypot(tx, ty, tz) || 1
        tangents[i * 3] = tx / len
        tangents[i * 3 + 1] = ty / len
        tangents[i * 3 + 2] = tz / len
    }

    return tangents
}
export function createNormalMapCanvas(size = 256, freq = 8): HTMLCanvasElement {
    const c = document.createElement('canvas')
    c.width = c.height = size
    const ctx = c.getContext('2d')!
    const img = ctx.createImageData(size, size)

    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const u = x / size, v = y / size
            const w = Math.PI * 2 * freq
            // 高度场 h = sin(u*w) * cos(v*w)，梯度即法线的 xy
            const dx = Math.cos(u * w) * w
            const dy = -Math.sin(v * w) * w
            // 法线 = normalize(-dx, -dy, 1)，缩放一下避免过陡
            const nx = -dx * 0.02, ny = -dy * 0.02, nz = 1
            const len = Math.hypot(nx, ny, nz)

            const i = (y * size + x) * 4
            img.data[i] = ((nx / len) * 0.5 + 0.5) * 255
            img.data[i + 1] = ((ny / len) * 0.5 + 0.5) * 255
            img.data[i + 2] = ((nz / len) * 0.5 + 0.5) * 255
            img.data[i + 3] = 255
        }
    }
    ctx.putImageData(img, 0, 0)
    return c
}

export function isArrayBufferView(
    image: TexImageSource | ArrayBufferView,
): image is ArrayBufferView {
    return ArrayBuffer.isView(image)
}

// src/shaderPlan/S2/utils.ts 里加

function faceToDirection(face: number, s: number, t: number): [number, number, number] {
    switch (face) {
        case 0: return [1, -t, -s]   // +X
        case 1: return [-1, -t, s]   // -X
        case 2: return [s, 1, t]   // +Y
        case 3: return [s, -1, -t]   // -Y
        case 4: return [s, -t, 1]   // +Z
        case 5: return [-s, -t, -1]   // -Z
        default: return [0, 0, 1]
    }
}

function skyColor(dir: [number, number, number]): [number, number, number] {
    const [x, y, z] = dir
    const len = Math.hypot(x, y, z) || 1
    const ny = y / len              // -1（正下方）到 +1（正上方）

    if (ny >= 0) {
        // 天空：地平线浅白蓝 → 天顶深蓝
        const k = Math.pow(ny, 0.5)
        return [
            0.75 + (0.15 - 0.75) * k,
            0.85 + (0.35 - 0.85) * k,
            0.95 + (0.90 - 0.95) * k,
        ]
    } else {
        // 地面：地平线浅白蓝 → 地下褐
        const k = Math.pow(-ny, 0.5)
        return [
            0.75 + (0.30 - 0.75) * k,
            0.85 + (0.22 - 0.85) * k,
            0.95 + (0.15 - 0.95) * k,
        ]
    }
}

export function createSkyCubemap(size = 64): Uint8Array[] {
    const faces: Uint8Array[] = []

    for (let face = 0; face < 6; face++) {
        const data = new Uint8Array(size * size * 4)

        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                // 像素 → 面内坐标 [-1, 1]
                const s = ((x + 0.5) / size) * 2 - 1
                const t = ((y + 0.5) / size) * 2 - 1

                const dir = faceToDirection(face, s, t)
                const c = skyColor(dir)

                const i = (y * size + x) * 4
                data[i] = Math.round(c[0] * 255)
                data[i + 1] = Math.round(c[1] * 255)
                data[i + 2] = Math.round(c[2] * 255)
                data[i + 3] = 255
            }
        }
        faces.push(data)
    }
    return faces
}

const DEBUG_COLORS = [
    [255, 0, 0],     // +X 红
    [0, 255, 0],     // -X 绿
    [0, 0, 255],     // +Y 蓝
    [255, 255, 0],   // -Y 黄
    [255, 0, 255],   // +Z 品红
    [0, 255, 255],   // -Z 青
]

export function createDebugCubemap(size = 64): Uint8Array[] {
    return DEBUG_COLORS.map(c => {
        const data = new Uint8Array(size * size * 4)
        for (let i = 0; i < size * size; i++) {
            data[i * 4] = c[0]
            data[i * 4 + 1] = c[1]
            data[i * 4 + 2] = c[2]
            data[i * 4 + 3] = 255
        }
        return data
    })
}
export const QuadVertexString = `#version 300 es
void main(){
    gl_Position=vec4(
        float(gl_VertexID&1)*2.-1.,
        float(gl_VertexID>>1)*2.-1.,
        0,1
    );
}
`
export const irradFragString = `#version 300 es
precision highp float;
precision highp samplerCube;

out vec4 fragColor;

uniform samplerCube uEnvMap;
uniform int uFaceIndex;
uniform float uSampleDelta;
uniform float uTargetSize;

const float PI=3.14159265359;

// 面内uv->方向向量
// 必须和 CPU 版 faceToDirection 完全一致
vec3 faceToDirection(int face, vec2 uv) {
    float s = uv.x * 2.0 - 1.0;
    float t = uv.y * 2.0 - 1.0;

    if (face == 0) return normalize(vec3( 1.0, -t, -s));
    if (face == 1) return normalize(vec3(-1.0, -t,  s));
    if (face == 2) return normalize(vec3(  s,  1.0,  t));
    if (face == 3) return normalize(vec3(  s, -1.0, -t));
    if (face == 4) return normalize(vec3(  s, -t,  1.0));
    return normalize(vec3(-s, -t, -1.0));
}

// 从N构造切线空间
void buildBasis(vec3 N, out vec3 T, out vec3 B) {
    float s = N.z >= 0.0 ? 1.0 : -1.0;
    float a = -1.0 / (s + N.z);
    float b = N.x * N.y * a;
    T = vec3(1.0 + s * N.x * N.x * a, s * b, -s * N.x);
    B = vec3(b, s + N.y * N.y * a, -N.y);
}

void main(){
    // 当前像素在面内的uv
    // 自动对应当前正在写的像素（不依赖顶点 UV）
    // 画的是全屏 quad，直接屏幕空间推导最省事
    // 少一个顶点属性/插值链路，避免 UV 传错
    vec2 uv=gl_FragCoord.xy/uTargetSize;
    vec3 N=faceToDirection(uFaceIndex,uv);
    
    vec3 T,B;
    buildBasis(N,T,B);

    vec3 irradiance=vec3(0);

    for(float phi=0.;phi<2.0*PI;phi+=uSampleDelta){
        for(float theta=0.;theta<0.5*PI;theta+=uSampleDelta){
            //切线空间半球采样
            float sinTheta=sin(theta);
            float cosTheta=cos(theta);
            float cosPhi=cos(phi);
            float sinPhi=sin(phi);
            vec3 tangentSample=vec3(sinTheta*cosPhi,sinTheta*sinPhi,cosTheta);
            // 切线空间->世界空间
            vec3 sampleVec=mat3(T,B,N)*tangentSample;
            // irradiance+=texture(uEnvMap,sampleVec).rgb*cosTheta*sinTheta;
            irradiance += textureLod(uEnvMap, sampleVec, 0.0).rgb * cosTheta * sinTheta;
        }
    }
    
    // irradiance=PI*irradiance/nrSamples;
    irradiance = irradiance * uSampleDelta * uSampleDelta;
    fragColor=vec4(irradiance,1.);
}
`

export const prefilterFragString = `#version 300 es
precision highp float;
precision highp samplerCube;

out vec4 fragColor;

uniform int uFaceIndex;
uniform float uRoughness;
uniform float uTargetSize;
uniform float uSourceWidth;
uniform float uSourceHeight;
uniform sampler2D uEquirect;
const float PI=3.14159265359;
const uint SAMPLE_COUNT=2048u;

vec3 importanceSampleGGX(vec2 Xi, vec3 N, float a) {
    float phi = 2.0 * PI * Xi.x;
    float cosTheta = sqrt((1.0 - Xi.y) / (1.0 + (a * a - 1.0) * Xi.y));
    float sinTheta = sqrt(1.0 - cosTheta * cosTheta);

    vec3 H = vec3(cos(phi) * sinTheta, sin(phi) * sinTheta, cosTheta);

    vec3 up = abs(N.z) < 0.999 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
    vec3 T = normalize(cross(up, N));
    vec3 B = cross(N, T);
    return normalize(T * H.x + B * H.y + N * H.z);
}

float radicalInverse_VdC(uint bits) {
    bits = (bits << 16u) | (bits >> 16u);
    bits = ((bits & 0x55555555u) << 1u) | ((bits & 0xAAAAAAAAu) >> 1u);
    bits = ((bits & 0x33333333u) << 2u) | ((bits & 0xCCCCCCCCu) >> 2u);
    bits = ((bits & 0x0F0F0F0Fu) << 4u) | ((bits & 0xF0F0F0F0u) >> 4u);
    bits = ((bits & 0x00FF00FFu) << 8u) | ((bits & 0xFF00FF00u) >> 8u);
    return float(bits) * 2.3283064365386963e-10;
}
vec3 faceToDirection(int face, vec2 uv) {
    float s = uv.x * 2.0 - 1.0;
    float t = uv.y * 2.0 - 1.0;

    if (face == 0) return normalize(vec3( 1.0, -t, -s));
    if (face == 1) return normalize(vec3(-1.0, -t,  s));
    if (face == 2) return normalize(vec3(  s,  1.0,  t));
    if (face == 3) return normalize(vec3(  s, -1.0, -t));
    if (face == 4) return normalize(vec3(  s, -t,  1.0));
    return normalize(vec3(-s, -t, -1.0));
}

vec2 hammersley(uint i, uint N) {
    return vec2(float(i) / float(N), radicalInverse_VdC(i));
}

vec2 dirToEquirect(vec3 d){
    float u = atan(-d.z, d.x) / (2.0 * PI) + 0.5;   // ← 和 D4-2 一致，必须有负号
    float v = acos(clamp(d.y, -1.0, 1.0)) / PI;
    return vec2(u, v);
}

void main(){
    vec2 uv=gl_FragCoord.xy/uTargetSize;
    vec3 N=faceToDirection(uFaceIndex,uv);
    
    vec3 V=N;
    vec3 R=N;

    float a=uRoughness*uRoughness;

    vec3 sum=vec3(0.);
    float weightSum=0.;

    for(uint i=0u;i<SAMPLE_COUNT;i++){
        vec2 Xi=hammersley(i,SAMPLE_COUNT);
        vec3 H=importanceSampleGGX(Xi,N,a);
        vec3 L=normalize(2.*dot(V,H)*H-V);

        float NdotL=max(dot(N,L),0.);

        if(NdotL > 0.){
            float NdotH = max(dot(N, H), 0.);
            float HdotV = max(dot(H, V), 0.);
            float D = (a*a) / (PI * pow(NdotH*NdotH*(a*a-1.) + 1., 2.));
            float pdf = D * NdotH / (4. * HdotV) + 0.0001;

            // equirect 每个 texel 的平均立体角
            float saTexel  = 4.0 * PI / (uSourceWidth * uSourceHeight);
            float saSample = 1. / (float(SAMPLE_COUNT) * pdf + 0.0001);
            float mipLevel = uRoughness == 0. ? 0. : 0.5 * log2(saSample / saTexel);
            mipLevel = max(mipLevel, 1.0);
            sum += textureLod(uEquirect, dirToEquirect(L), mipLevel).rgb * NdotL;
            weightSum += NdotL;
        }
    }
    fragColor=vec4(min(sum/max(weightSum,0.0001),vec3(65504)),1.);
}

`

const brdfLutFragString = `#version 300 es
precision highp float;
out vec4 fragColor;

uniform vec2 uResolution;

const float PI=3.14159265359;
const uint SAMPLE_COUNT=1024u;

vec3 importanceSampleGGX(vec2 Xi, vec3 N, float a) {
    float phi = 2.0 * PI * Xi.x;
    float cosTheta = sqrt((1.0 - Xi.y) / (1.0 + (a * a - 1.0) * Xi.y));
    float sinTheta = sqrt(1.0 - cosTheta * cosTheta);

    vec3 H = vec3(cos(phi) * sinTheta, sin(phi) * sinTheta, cosTheta);

    vec3 up = abs(N.z) < 0.999 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
    vec3 T = normalize(cross(up, N));
    vec3 B = cross(N, T);
    return normalize(T * H.x + B * H.y + N * H.z);
}

float radicalInverse_VdC(uint bits) {
    bits = (bits << 16u) | (bits >> 16u);
    bits = ((bits & 0x55555555u) << 1u) | ((bits & 0xAAAAAAAAu) >> 1u);
    bits = ((bits & 0x33333333u) << 2u) | ((bits & 0xCCCCCCCCu) >> 2u);
    bits = ((bits & 0x0F0F0F0Fu) << 4u) | ((bits & 0xF0F0F0F0u) >> 4u);
    bits = ((bits & 0x00FF00FFu) << 8u) | ((bits & 0xFF00FF00u) >> 8u);
    return float(bits) * 2.3283064365386963e-10;
}

vec2 hammersley(uint i, uint N) {
    return vec2(float(i) / float(N), radicalInverse_VdC(i));
}

// IBL版本的G
float geometrySchlickGGX(float NdotV,float roughness){
    float a=roughness;
    float k=(a*a)/2.;
    return NdotV/(NdotV*(1.-k)+k);
}

float GeometrySmith(float NdotV,float NdotL,float roughness){
    return geometrySchlickGGX(NdotV,roughness)*geometrySchlickGGX(NdotL,roughness);
}

vec2 integrateBRDF(float NdotV,float roughness){
    vec3 V=vec3(sqrt(1.-NdotV*NdotV),0.,NdotV);
    vec3 N=vec3(0.,0.,1.);

    float A=0.;
    float B=0.;

    for (uint i = 0u; i < SAMPLE_COUNT; i++) {
        vec2 Xi = hammersley(i, SAMPLE_COUNT);
        vec3 H = importanceSampleGGX(Xi, N, roughness * roughness);
        vec3 L = normalize(2.0 * dot(V, H) * H - V);

        float NdotL = max(L.z, 0.0);
        float NdotH = max(H.z, 0.0);
        float VdotH = max(dot(V, H), 0.0);

        if (NdotL > 0.0) {
            float G = GeometrySmith(NdotV, NdotL, roughness);
            float G_Vis = (G * VdotH) / (NdotH * NdotV);
            float Fc = pow(1.0 - VdotH, 5.0);
            A += (1.0 - Fc) * G_Vis;
            B += Fc * G_Vis;
        }
    }
    return vec2(A, B) / float(SAMPLE_COUNT);
}

void main(){
    vec2 uv=gl_FragCoord.xy/uResolution;
    vec2 AB=integrateBRDF(uv.x,uv.y);
    fragColor=vec4(AB,0.,1.);
}

`

export function createIrradianceMap(gl: WebGL2RenderingContext, envMap: WebGLTexture, size: number) {
    const target = new CubeRenderTarget(size, 1, 'rgba16f')
    target.init(gl)
    const material = new Material({})
    material.initShader(gl, QuadVertexString, irradFragString)
    material.uniforms['uEnvMap'] = 0;
    material.uniforms['uSampleDelta'] = 0.025
    material.uniforms['uTargetSize'] = size

    const emptyVao = gl.createVertexArray()
    gl.bindVertexArray(emptyVao)

    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, envMap)

    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.CULL_FACE)

    gl.clearColor(0, 0, 0, 1)
    for (let face = 0; face < 6; face++) {
        target.bindFace(gl, face)
        gl.clear(gl.COLOR_BUFFER_BIT)

        gl.useProgram(material.program)
        material.uniforms.uFaceIndex = face;
        material.uploadUniforms(gl)

        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
    gl.bindVertexArray(null)
    target.unbind(gl)
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, null)
    return target.handle
}

export function createPrefilteredMap(
    gl: WebGL2RenderingContext,
    equirectTex: WebGLTexture,
    srcWidth: number,
    srcHeight: number,
    size: number,
    maxMip: number,
) {
    const target = new CubeRenderTarget(size, maxMip, 'rgba16f')
    target.init(gl)

    const material = new Material({})
    material.initShader(gl, QuadVertexString, prefilterFragString)
    material.uniforms.uEquirect = 0
    material.uniforms.uSourceWidth = srcWidth
    material.uniforms.uSourceHeight = srcHeight

    const emptyVAO = gl.createVertexArray()
    gl.bindVertexArray(emptyVAO)

    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, equirectTex)

    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.CULL_FACE)

    gl.clearColor(0, 0, 0, 1)

    for (let mip = 0; mip < maxMip; mip++) {
        const roughness = mip / (maxMip - 1);
        const mipSize = Math.max(1, size >> mip);
        material.uniforms.uRoughness = roughness
        material.uniforms.uTargetSize = mipSize

        for (let face = 0; face < 6; face++) {
            target.bindFace(gl, face, mip)
            gl.clear(gl.COLOR_BUFFER_BIT)

            gl.useProgram(material.program)
            material.uniforms.uFaceIndex = face;
            material.uploadUniforms(gl)

            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
        }
    }
    gl.bindVertexArray(null)
    target.unbind(gl)
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, null)
    const px = new Float32Array(4)
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo)
    for (let mip = 0; mip < maxMip; mip++) {
        const s = Math.max(1, size >> mip)
        gl.framebufferTexture2D(
            gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0,
            gl.TEXTURE_CUBE_MAP_POSITIVE_X, target.handle, mip
        )
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, px)
        console.log(`mip ${mip} ${s}x${s}:`,
            px[0].toFixed(4), px[1].toFixed(4), px[2].toFixed(4))
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    return target.handle
}
export function createBrdfLUT(gl: WebGL2RenderingContext, size: number): WebGLTexture {
    if (!gl.getExtension("EXT_color_buffer_float")) {
        throw new Error("需要ext_color_buffer_float")
    }

    const target = new RenderTarget(gl, size, size, 'rgba16f')
    target.bind(gl)

    const material = new Material({})
    material.initShader(gl, QuadVertexString, brdfLutFragString)
    material.uniforms.uResolution = [size, size]

    const vao = gl.createVertexArray()
    gl.bindVertexArray(vao)
    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.CULL_FACE)
    gl.clearColor(0, 0, 0, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)

    gl.useProgram(material.program)
    material.uploadUniforms(gl)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)

    gl.bindVertexArray(null)
    target.unbind(gl)

    return target.colorTex
}
export const downsampleFragString = `#version 300 es
precision highp float;
precision highp samplerCube;
out vec4 fragColor;

uniform samplerCube uSrc;
uniform int   uFaceIndex;
uniform float uTargetSize;
uniform float uSrcLevel;

vec3 faceToDirection(int face, vec2 uv) {
    float s = uv.x * 2.0 - 1.0;
    float t = uv.y * 2.0 - 1.0;
    if (face == 0) return normalize(vec3( 1.0, -t, -s));
    if (face == 1) return normalize(vec3(-1.0, -t,  s));
    if (face == 2) return normalize(vec3(  s,  1.0,  t));
    if (face == 3) return normalize(vec3(  s, -1.0, -t));
    if (face == 4) return normalize(vec3(  s, -t,  1.0));
    return normalize(vec3(-s, -t, -1.0));
}

void main(){
    vec2 texel = 1.0 / uTargetSize;
    vec3 sum = vec3(0.0);
    // 2×2 box，每个子样本按 3D 方向采样 → 硬件跨面插值，面边缘连续
    for (int j = 0; j < 2; j++) {
        for (int i = 0; i < 2; i++) {
            vec2 uv = gl_FragCoord.xy / uTargetSize
                    + (vec2(float(i), float(j)) - 0.5) * texel;
            vec3 dir = faceToDirection(uFaceIndex, uv);
            sum += textureLod(uSrc, dir, uSrcLevel).rgb;
        }
    }
    fragColor = vec4(min(sum * 0.25, vec3(65504.0)), 1.0);
}
`

export const equirectToCubeFragString = `#version 300 es
precision highp float;
out vec4 fragColor;

uniform sampler2D uEquirect;
uniform int   uFaceIndex;
uniform float uTargetSize;

const float PI = 3.14159265359;

vec3 faceToDirection(int face, vec2 uv) {
    float s = uv.x * 2.0 - 1.0;
    float t = uv.y * 2.0 - 1.0;

    if (face == 0) return normalize(vec3( 1.0, -t, -s));
    if (face == 1) return normalize(vec3(-1.0, -t,  s));
    if (face == 2) return normalize(vec3(  s,  1.0,  t));
    if (face == 3) return normalize(vec3(  s, -1.0, -t));
    if (face == 4) return normalize(vec3(  s, -t,  1.0));
    return normalize(vec3(-s, -t, -1.0));
}

void main(){
    vec2 uv  = gl_FragCoord.xy / uTargetSize;
    vec3 dir = faceToDirection(uFaceIndex, uv);

    // 方向 → equirect UV
    float u = atan(-dir.z, dir.x) / (2.0 * PI) + 0.5;
    float v = acos(clamp(dir.y, -1.0, 1.0)) / PI;

    vec3 color = texture(uEquirect, vec2(u, v)).rgb;
    fragColor = vec4(min(color, vec3(65504.0)), 1.0);
}
`

export function createEquirectTexture(
    gl: WebGL2RenderingContext,
    hdr: { width: number; height: number; data: Float32Array },
): WebGLTexture {
    const { width, height, data } = hdr

    // ① RGB → RGBA
    const rgba = new Float32Array(width * height * 4)
    for (let i = 0; i < width * height; i++) {
        rgba[i * 4] = data[i * 3]
        rgba[i * 4 + 1] = data[i * 3 + 1]
        rgba[i * 4 + 2] = data[i * 3 + 2]
        rgba[i * 4 + 3] = 1
    }

    // ② 选格式
    const hasFloatLinear = !!gl.getExtension('OES_texture_float_linear')
    const internalFormat = hasFloatLinear ? gl.RGBA32F : gl.RGBA16F

    // ③ 16F 时钳制，防止 94576 溢出成 Infinity
    if (!hasFloatLinear) {
        const MAX = 65504
        for (let i = 0; i < rgba.length; i++) {
            if (rgba[i] > MAX) rgba[i] = MAX
        }
        console.warn('不支持 32F 线性过滤，降级 16F 并钳制到 65504')
    }

    const tex = gl.createTexture()!
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, tex)

    // ④ 显式关掉 Y 翻转
    //    Textures.ts:63 里全局设过 UNPACK_FLIP_Y_WEBGL = true，
    //    对 ArrayBufferView 是否生效各家实现不一，显式关掉最稳
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)

    gl.texImage2D(
        gl.TEXTURE_2D, 0, internalFormat,
        width, height, 0,
        gl.RGBA, gl.FLOAT, rgba,
    )

    // ⑤ 关键参数
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT)          // 水平要重复，接缝才连续
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)   // 垂直不重复
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)      // ← 不用 MIPMAP
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.bindTexture(gl.TEXTURE_2D, null)
    return tex
}

export function createCubeMapFromEquirect(
    gl: WebGL2RenderingContext,
    equirectTex: WebGLTexture,
    size: number,
): WebGLTexture {
    const mipCount = Math.floor(Math.log2(size)) + 1     // 1024 → 11
    const target = new CubeRenderTarget(size, mipCount, 'rgba16f')
    target.init(gl)

    const material = new Material({})
    material.initShader(gl, QuadVertexString, equirectToCubeFragString)
    material.uniforms.uEquirect = 0
    material.uniforms.uTargetSize = size

    const vao = gl.createVertexArray()
    gl.bindVertexArray(vao)

    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, equirectTex)

    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.CULL_FACE)
    gl.clearColor(0, 0, 0, 1)

    // 只渲染 mip 0 的 6 个面
    for (let face = 0; face < 6; face++) {
        target.bindFace(gl, face, 0)
        gl.clear(gl.COLOR_BUFFER_BIT)
        gl.useProgram(material.program)
        material.uniforms.uFaceIndex = face
        material.uploadUniforms(gl)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }

    gl.bindVertexArray(null)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)        // ← 必须在 bindTexture 之前
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, target.handle)
    gl.generateMipmap(gl.TEXTURE_CUBE_MAP)
    const err = gl.getError()
    if (err) console.error('generateMipmap 失败 0x' + err.toString(16))
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, null)
    gl.bindTexture(gl.TEXTURE_2D, null)

    return target.handle
}

export function createBloomedEquirect(gl: WebGL2RenderingContext, equirectTex: WebGLTexture, size: number) {
    const rt1 = new RenderTarget(gl, size, size, 'rgba16f')
    const emptyVao = gl.createVertexArray()
    gl.bindVertexArray(emptyVao)
    // 提取高光
    const postprocessMat = new PostProcessMaterial({})
    postprocessMat.initShader(gl)
    postprocessMat.effect = "bright"
    postprocessMat.uniforms.uEffect = EFFECT_MAP[postprocessMat.effect]
    postprocessMat.uniforms.uThreshold = 1
    postprocessMat.uniforms.uSoftKnee = 0.1
    postprocessMat.uniforms.uSceneTexture = 0
    postprocessMat.uniforms.uResolution = [size, size]
    rt1.bind(gl)
    gl.useProgram(postprocessMat.program)
    postprocessMat.uploadUniforms(gl)
    gl.bindTexture(gl.TEXTURE_2D, equirectTex)
    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.CULL_FACE)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    rt1.unbind(gl)
    gl.bindTexture(gl.TEXTURE_2D, null)

    // 降采样
    postprocessMat.effect = "downsample"
    postprocessMat.uniforms.uEffect = EFFECT_MAP[postprocessMat.effect]
    postprocessMat.uniforms.uSceneTexture = 0
    const pingRT1 = new RenderTarget(gl, size / 2, size / 2, 'rgba16f')
    pingRT1.bind(gl)
    postprocessMat.uniforms.uResolution = [rt1.width, rt1.height]
    postprocessMat.uploadUniforms(gl)
    gl.bindTexture(gl.TEXTURE_2D, rt1.colorTex)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    pingRT1.unbind(gl)
    gl.bindTexture(gl.TEXTURE_2D, null)

    const pingRT2 = new RenderTarget(gl, size / 4, size / 4, 'rgba16f')
    pingRT2.bind(gl)
    postprocessMat.uniforms.uResolution = [pingRT1.width, pingRT1.height]
    postprocessMat.uploadUniforms(gl)
    gl.bindTexture(gl.TEXTURE_2D, pingRT1.colorTex)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    pingRT2.unbind(gl)
    gl.bindTexture(gl.TEXTURE_2D, null)

    const pingRT3 = new RenderTarget(gl, size / 8, size / 8, 'rgba16f')
    pingRT3.bind(gl)
    postprocessMat.uniforms.uResolution = [pingRT2.width, pingRT2.height]
    postprocessMat.uploadUniforms(gl)
    gl.bindTexture(gl.TEXTURE_2D, pingRT2.colorTex)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    pingRT3.unbind(gl)
    gl.bindTexture(gl.TEXTURE_2D, null)

    const pingRT4 = new RenderTarget(gl, size / 16, size / 16, 'rgba16f')
    pingRT4.bind(gl)
    postprocessMat.uniforms.uResolution = [pingRT3.width, pingRT3.height]
    postprocessMat.uploadUniforms(gl)
    gl.bindTexture(gl.TEXTURE_2D, pingRT3.colorTex)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    pingRT4.unbind(gl)
    gl.bindTexture(gl.TEXTURE_2D, null)

    const pingRT5 = new RenderTarget(gl, size / 32, size / 32, 'rgba16f')
    pingRT5.bind(gl)
    postprocessMat.uniforms.uResolution = [pingRT4.width, pingRT4.height]
    postprocessMat.uploadUniforms(gl)
    gl.bindTexture(gl.TEXTURE_2D, pingRT4.colorTex)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    pingRT5.unbind(gl)
    gl.bindTexture(gl.TEXTURE_2D, null)

    // 升采样
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE)
    postprocessMat.effect = "upsample"
    postprocessMat.uniforms.uEffect = EFFECT_MAP[postprocessMat.effect]
    pingRT4.bind(gl)
    postprocessMat.uniforms.uResolution = [pingRT5.width, pingRT5.height]
    postprocessMat.uploadUniforms(gl)
    gl.bindTexture(gl.TEXTURE_2D, pingRT5.colorTex)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    pingRT4.unbind(gl)
    gl.bindTexture(gl.TEXTURE_2D, null)

    pingRT3.bind(gl)
    postprocessMat.uniforms.uResolution = [pingRT4.width, pingRT4.height]
    postprocessMat.uploadUniforms(gl)
    gl.bindTexture(gl.TEXTURE_2D, pingRT4.colorTex)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    pingRT3.unbind(gl)
    gl.bindTexture(gl.TEXTURE_2D, null)

    pingRT2.bind(gl)
    postprocessMat.uniforms.uResolution = [pingRT3.width, pingRT3.height]
    postprocessMat.uploadUniforms(gl)
    gl.bindTexture(gl.TEXTURE_2D, pingRT3.colorTex)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    pingRT2.unbind(gl)
    gl.bindTexture(gl.TEXTURE_2D, null)

    pingRT1.bind(gl)
    postprocessMat.uniforms.uResolution = [pingRT2.width, pingRT2.height]
    postprocessMat.uploadUniforms(gl)
    gl.bindTexture(gl.TEXTURE_2D, pingRT2.colorTex)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    pingRT1.unbind(gl)
    gl.bindTexture(gl.TEXTURE_2D, null)

    gl.disable(gl.BLEND)

    const rt = new RenderTarget(gl, size, size, 'rgba16f')
    rt.bind(gl)
    const compositeMat = new CompositeMaterial({})
    compositeMat.initShader(gl)
    compositeMat.uniforms.uSceneTexture = 0
    compositeMat.uniforms.uBloomTexture = 1
    compositeMat.uniforms.uIntensity = 0.2
    compositeMat.uniforms.uExposure = 0
    gl.useProgram(compositeMat.program)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, equirectTex)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, pingRT1.colorTex)
    compositeMat.uploadUniforms(gl)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    rt.unbind(gl)
    gl.bindTexture(gl.TEXTURE_2D, null)

    return rt.colorTex
}


function verifyOrtho() {
    const N = 100000
    const basis = new Float32Array(9)
    const sum = new Float64Array(81)
    for (let i = 0; i < N; i++) {
        const z = Math.random() * 2 - 1
        const phi = Math.random() * 2 * Math.PI
        const r = Math.sqrt(1 - z * z)
        shBasis(r * Math.cos(phi), r * Math.sin(phi), z, basis)
        for (let a = 0; a < 9; a++)
            for (let b = 0; b < 9; b++)
                sum[a * 9 + b] += basis[a] * basis[b]
    }
    const scale = 4 * Math.PI / N
    const m = Array.from({ length: 9 }, (_, a) =>
        Array.from({ length: 9 }, (_, b) => (sum[a * 9 + b] * scale).toFixed(2))
    )
    console.table(m)
}
// verifyOrtho()