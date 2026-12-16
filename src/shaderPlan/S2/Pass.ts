
import { EFFECT_MAP } from "./Constants"
import type { Object3D } from "./Object3D"
import { CompositeMaterial, Material, MeshDepthMaterial, MeshStandardMaterial, PostProcessMaterial } from "./Materials"
import type { Renderer } from "./Renderer"
import { RenderTarget } from "./RenderTarget"
import { CubeTexture } from "./Textures"
import { createIrradianceMap, createSkyCubemap } from "./utils"
import { mat4, vec3 } from "gl-matrix"
import type { Camera } from "./Camera"

export interface PassContext {
    readBuffer: RenderTarget
    writeBuffer: RenderTarget
    textures: Map<string, WebGLTexture>
    renderer: Renderer
}
type PassInputs = {
    tex: WebGLTexture,
    unit: number
}
export class Pass {
    enabled: boolean = true
    needsSwap: boolean = false
    protected gl!: WebGL2RenderingContext
    material: Material = new Material({})
    emptyVAO!: WebGLVertexArrayObject
    render(ctx: PassContext): void { }
    setSize(width: number, height: number): void { }
    init(gl: WebGL2RenderingContext): void {
        this.gl = gl
        this.emptyVAO = gl.createVertexArray()
    }
    run(opt: {
        target: RenderTarget | null,
        material: Material,
        inputs: PassInputs[],
        clear?: boolean
    }) {
        const { target, material, inputs, clear = true } = opt
        if (target) {
            target.bind(this.gl)
        } else {
            this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null)
            this.gl.viewport(0, 0, this.gl.drawingBufferWidth, this.gl.drawingBufferHeight)
        }
        this.gl.disable(this.gl.DEPTH_TEST)
        this.gl.clearColor(0, 0, 0, 1)
        this.gl.disable(this.gl.CULL_FACE)
        if (clear) this.gl.clear(this.gl.COLOR_BUFFER_BIT)
        this.gl.useProgram(material.program)
        this.gl.bindVertexArray(this.emptyVAO)
        for (let i = 0; i < inputs.length; i++) {
            const element = inputs[i];
            this.gl.activeTexture(this.gl.TEXTURE0 + element.unit)
            this.gl.bindTexture(this.gl.TEXTURE_2D, element.tex)
        }
        material.uploadUniforms(this.gl)
        this.gl.drawArrays(this.gl.TRIANGLE_STRIP, 0, 4)
        this.gl.bindVertexArray(null)
        // 解绑
        for (let i = 0; i < inputs.length; i++) {
            const element = inputs[i];
            this.gl.activeTexture(this.gl.TEXTURE0 + element.unit)
            this.gl.bindTexture(this.gl.TEXTURE_2D, null)
        }
    }
}

export class RenderPass extends Pass {
    enabled: boolean = true
    needsSwap: boolean = true
    constructor(
        private scene: Object3D[],
        private camera: Camera
    ) {
        super()
    }
    init(gl: WebGL2RenderingContext) {
        super.init(gl)
        const material = new PostProcessMaterial({})
        material.effect = "none"
        material.initShader(this.gl)
        this.material = material
    }
    render(ctx: PassContext): void {
        if (ctx.writeBuffer === null) return
        ctx.writeBuffer.bind(this.gl)
        this.gl.enable(this.gl.DEPTH_TEST)
        ctx.renderer.render(this.scene, this.camera, ctx.textures)
        ctx.writeBuffer.unbind(this.gl)
    }
    setSize(width: number, height: number): void {
    }
}

export class BloomPass extends Pass {
    enabled: boolean = true
    needsSwap: boolean = true
    compositeMaterial!: CompositeMaterial
    mip0A!: RenderTarget
    mip0B!: RenderTarget
    mip1A!: RenderTarget
    mip1B!: RenderTarget
    mip2A!: RenderTarget
    mip2B!: RenderTarget
    constructor() {
        super()
    }
    render(ctx: PassContext): void {
        let { readBuffer, writeBuffer } = ctx;
        this.material.uniforms.uResolution = [readBuffer.width, readBuffer.height]
        if (!writeBuffer) return console.error("writeBuffer为空")
        const pm = this.material as PostProcessMaterial
        // 亮度提取
        pm.effect = "bright"
        pm.uniforms.uEffect = EFFECT_MAP[pm.effect]
        pm.uniforms.uResolution = [writeBuffer.width, writeBuffer.height]

        // 提取亮部
        super.run({
            material: pm,
            target: this.mip0A,
            inputs: [
                {
                    tex: readBuffer.colorTex,
                    unit: 0
                }
            ]
        })
        // pingRT->blurH->pongRT->blurV->pingRT :第一级模糊
        this.runBlur(this.mip0A, this.mip0B)
        // pingRT->降采样->mip1A
        this.downsample(this.mip0A, this.mip1A, pm)
        // mip1A->blurH->mip1B->blurV->mip1A :第二级
        this.runBlur(this.mip1A, this.mip1B)
        // mip1A->降采样mip2A
        this.downsample(this.mip1A, this.mip2A, pm)
        // mip2A->blurH->mip2B->blurV->mipA:第三级
        this.runBlur(this.mip2A, this.mip2B)
        // 开启混合，渲染小的mip到大的mip上
        pm.effect = "none"
        pm.uniforms.uEffect = EFFECT_MAP[pm.effect]
        this.gl.enable(this.gl.BLEND)
        this.gl.blendFunc(this.gl.ONE, this.gl.ONE)
        // mip2A->mip1A
        super.run({
            target: this.mip1A,
            material: pm,
            inputs: [
                {
                    unit: 0,
                    tex: this.mip2A.colorTex
                }
            ],
            clear: false
        })
        // mip1A->mip0A
        super.run({
            target: this.mip0A,
            material: pm,
            inputs: [
                {
                    unit: 0,
                    tex: this.mip1A.colorTex
                },
            ],
            clear: false
        })
        // mip0A->pingRT
        this.gl.disable(this.gl.BLEND)
        super.run({
            target: ctx.writeBuffer,
            material: this.compositeMaterial,
            inputs: [
                {
                    unit: 0,
                    tex: ctx.readBuffer.colorTex
                },
                {
                    unit: 1,
                    tex: this.mip0A.colorTex
                }
            ],
            clear: true
        })

    }
    private downsample(src: RenderTarget, dst: RenderTarget, mat: PostProcessMaterial) {
        dst.bind(this.gl)
        mat.effect = "none"
        mat.uniforms.uEffect = EFFECT_MAP[mat.effect]
        this.gl.clear(this.gl.COLOR_BUFFER_BIT)
        this.gl.useProgram(mat.program)
        mat.uploadUniforms(this.gl)
        this.gl.activeTexture(this.gl.TEXTURE0)
        this.gl.bindTexture(this.gl.TEXTURE_2D, src.colorTex)
        this.gl.bindVertexArray(this.emptyVAO)
        this.gl.drawArrays(this.gl.TRIANGLE_STRIP, 0, 4)
        this.gl.bindVertexArray(null)

        this.gl.activeTexture(this.gl.TEXTURE0)
        this.gl.bindTexture(this.gl.TEXTURE_2D, null)
    }
    private runBlur(src: RenderTarget, dst: RenderTarget) {
        const pm = this.material as PostProcessMaterial
        pm.effect = "blurH"
        pm.uniforms.uEffect = EFFECT_MAP[pm.effect]
        pm.uniforms.uResolution = [dst.width, dst.height]
        super.run({
            target: dst,
            material: pm,
            inputs: [
                {
                    tex: src.colorTex,
                    unit: 0
                }
            ]
        });
        [dst, src] = [src, dst]
        pm.effect = 'blurV'
        pm.uniforms.uEffect = EFFECT_MAP[pm.effect]
        pm.uniforms.uResolution = [dst.width, dst.height]
        super.run({
            target: dst,
            material: pm,
            inputs: [
                {
                    tex: src.colorTex,
                    unit: 0
                }
            ]
        });
    }
    setSize(width: number, height: number): void {
        const w = Math.floor(width)
        const h = Math.floor(height)
        this.mip0A.setSize(this.gl, w / 2, h / 2)
        this.mip0B.setSize(this.gl, w / 2, h / 2)
        this.mip1A.setSize(this.gl, w / 4, h / 4)
        this.mip1B.setSize(this.gl, w / 4, h / 4)
        this.mip2A.setSize(this.gl, w / 8, h / 8)
        this.mip2B.setSize(this.gl, w / 8, h / 8)
    }
    init(gl: WebGL2RenderingContext): void {
        super.init(gl)
        const compositeMaterial = new CompositeMaterial({})
        this.compositeMaterial = compositeMaterial
        this.compositeMaterial.initShader(gl)
        const material = new PostProcessMaterial({})
        material.effect = 'bright'
        material.uniforms.uEffect = EFFECT_MAP[material.effect]
        this.material = material
        this.material.initShader(gl)
        const w = gl.drawingBufferWidth
        const h = gl.drawingBufferHeight
        this.mip0A = new RenderTarget(gl, w / 2, h / 2, 'rgba16f')
        this.mip0B = new RenderTarget(
            gl, this.mip0A.width, this.mip0A.height, "rgba16f",
        );
        this.mip1A = new RenderTarget(gl, w / 4, h / 4, 'rgba16f')
        this.mip1B = new RenderTarget(gl, w / 4, h / 4, 'rgba16f')
        this.mip2A = new RenderTarget(gl, w / 8, h / 8, 'rgba16f')
        this.mip2B = new RenderTarget(gl, w / 8, h / 8, 'rgba16f')
    }
}

export class OutputPass extends Pass {
    enabled: boolean = true
    needsSwap: boolean = true
    material2!: CompositeMaterial
    render(ctx: PassContext): void {
        super.run({
            target: ctx.writeBuffer,
            inputs: [
                {
                    tex: ctx.readBuffer.colorTex,
                    unit: 0
                },
            ],
            material: this.material2,
            clear: true
        })
        super.run({
            target: null,
            inputs: [
                {
                    tex: ctx.writeBuffer.colorTex,
                    unit: 0
                },
            ],
            material: this.material,
            clear: true
        })
    }
    setSize(width: number, height: number): void {

    }
    init(gl: WebGL2RenderingContext): void {
        super.init(gl)
        const material = new PostProcessMaterial({})
        material.effect = 'srgb'
        material.uniforms.uEffect = EFFECT_MAP[material.effect]
        this.material = material
        this.material.initShader(gl)

        const mat2 = new CompositeMaterial({})
        mat2.uniforms.uToneMap = 2
        mat2.initShader(gl)
        this.material2 = mat2
    }
}

export class ShaderPass extends Pass {
    needsSwap: boolean = true
    constructor(vertexString: string, fragString: string) {
        super()
        this.material = new Material({})
        this.material.vertexString = vertexString
        this.material.fragmentString = fragString
    }
    init(gl: WebGL2RenderingContext): void {
        super.init(gl)
        this.material.initShader(gl)
    }
    setSize(width: number, height: number): void {

    }
    render(ctx: PassContext): void {
        super.run({
            target: ctx.writeBuffer,
            inputs: [
                {
                    tex: ctx.readBuffer.colorTex,
                    unit: 0
                }
            ],
            material: this.material,
            clear: true
        })
    }
}

export class EffectComposer {
    readBuffer!: RenderTarget//始终指向下一阶段应该读取的结果
    writeBuffer!: RenderTarget//指向下一阶段应该写入的位置
    renderTarget1!: RenderTarget
    renderTarget2!: RenderTarget
    private renderer: Renderer
    gl!: WebGL2RenderingContext
    passes: Pass[] = []
    constructor(renderer: Renderer) {
        this.renderer = renderer
        this.gl = renderer.gl
        this.renderTarget1 = this.readBuffer = new RenderTarget(this.gl, this.gl.drawingBufferWidth, this.gl.drawingBufferHeight, 'rgba16f')
        this.renderTarget2 = this.writeBuffer = new RenderTarget(this.gl, this.gl.drawingBufferWidth, this.gl.drawingBufferHeight, 'rgba16f')
    }
    addPass(pass: Pass) {
        pass.init(this.gl)
        this.passes.push(pass)
    }
    order() {
        const renderPassIndex = this.passes.findIndex(item => item instanceof RenderPass)
        if (renderPassIndex > -1) {
            const renderPass = this.passes[renderPassIndex]
            this.passes.splice(renderPassIndex, 1)
            this.passes.unshift(renderPass)
        }
        const outputPassIndex = this.passes.findIndex(item => item instanceof OutputPass)
        if (outputPassIndex > -1) {
            const outputpass = this.passes[outputPassIndex]
            this.passes.splice(outputPassIndex, 1)
            this.passes.push(outputpass)
        }
    }

    render() {
        const textures = new Map()
        for (let index = 0; index < this.passes.length; index++) {
            const element = this.passes[index]
            if (!element?.enabled) continue
            element.render({
                writeBuffer: this.writeBuffer,
                readBuffer: this.readBuffer,
                textures,
                renderer: this.renderer
            })
            if (element.needsSwap) this.swapBuffer()
        }
    }
    swapBuffer() {
        [this.readBuffer, this.writeBuffer] = [this.writeBuffer, this.readBuffer]
    }
    setSize(width: number, height: number) {
        this.renderTarget1.setSize(this.gl, width, height)
        this.renderTarget2.setSize(this.gl, width, height)
        for (const p of this.passes) p.setSize(width, height)
    }
}

export class CubeMapPass extends Pass {
    vertexString = `#version 300 es
        void main(){
            gl_Position=vec4(
                float(gl_VertexID&1)*2.-1.,
                float(gl_VertexID>>1)*2.-1.,
                0,
                1
            );
        }
    `
    fragString = `#version 300 es
        precision highp float;
        out vec4 fragColor;
        uniform samplerCube uMap;
        uniform int uFaceIndex;
        uniform vec2 uResolution;
        uniform float uMipLevel;
        uniform float uExposure;
        uniform bool  uUseLod;
        uniform bool  uFlipY;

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
            vec2 uv=vec2(gl_FragCoord.x,uResolution.y-gl_FragCoord.y)/uResolution;
            
            vec3 N=faceToDirection(uFaceIndex,uv);
    
            vec3 c= uUseLod ? textureLod(uMap, N, uMipLevel).rgb
                              : texture(uMap, N).rgb;
            fragColor=vec4(c*uExposure,1.);
        }
    `
    needsSwap: boolean = true
    constructor(private cubeMap: WebGLTexture, private flipY: boolean = false) {
        super()
    }
    init(gl: WebGL2RenderingContext): void {
        super.init(gl)

        const mat = new MeshStandardMaterial({
            procedural: 'none', color: [1, 1, 1],
            metallic: 0,
            roughness: 0.9,
        })
        mat.map = this.cubeMap
        this.material = mat

        this.material.initShader(gl, this.vertexString, this.fragString)
        this.material.uniforms.uFaceIndex = 0;
        this.material.uniforms.uMap = 0;
        this.material.uniforms.uFlipY = 0;
    }
    render(ctx: PassContext): void {
        this.gl.activeTexture(this.gl.TEXTURE0)
        this.gl.bindTexture(this.gl.TEXTURE_CUBE_MAP, this.cubeMap)

        this.material.uniforms.uResolution = [
            ctx.writeBuffer.width,
            ctx.writeBuffer.height,
        ]

        super.run({
            target: ctx.writeBuffer,
            material: this.material,
            inputs: [],
            clear: true,
        })
    }
}

export class Map2DPass extends Pass {
    vertexString = `#version 300 es
        void main(){
            gl_Position=vec4(
                float(gl_VertexID&1)*2.-1.,
                float(gl_VertexID>>1)*2.-1.,
                0,
                1
            );
        }
    `
    fragString = `#version 300 es
        precision highp float;
        out vec4 fragColor;
        uniform sampler2D uMap;
        uniform vec2 uResolution;
        uniform float uExposure;

        void main(){
            vec2 uv=vec2(gl_FragCoord.x,uResolution.y-gl_FragCoord.y)/uResolution;
            vec3 c=texture(uMap,uv).rgb;
            fragColor=vec4(c,1);
        }
    `
    needsSwap: boolean = true
    constructor(private tex: WebGLTexture, private exposure: number = 1) {
        super()
    }
    init(gl: WebGL2RenderingContext): void {
        super.init(gl)
        this.material = new Material({})
        this.material.initShader(gl, this.vertexString, this.fragString)
        this.material.uniforms.uResolution = [gl.drawingBufferWidth, gl.drawingBufferHeight]
        this.material.uniforms.uExposure = this.exposure
        this.material.uniforms.uMap = 0
    }
    render(ctx: PassContext): void {
        super.run({
            target: ctx.writeBuffer,
            inputs: [
                {
                    tex: this.tex,
                    unit: 0
                }
            ],
            material: this.material,
            clear: true
        })
    }
}

export class SSAOPass extends Pass {
    vertexString = `#version 300 es
        void main(){
            gl_Position=vec4(
                float(gl_VertexID&1)*2.-1.,
                float(gl_VertexID>>1)*2.-1.,
                0,
                1
            );
        }
    `
    fragString = `#version 300 es
        precision highp float;
        uniform sampler2D uNoise;
        uniform sampler2D uDepth;
        uniform vec2 uResolution;
        uniform mat4 uInvProj;
        uniform mat4 uProj;
        uniform vec3 uKernel[16];
        uniform float uRadius;
        uniform float uBias;
        uniform float uAOIntensity;
        out vec4 fragColor;

        vec3 viewPos(vec2 uv){
            float d = texture(uDepth, uv).r;
            vec4 clip=vec4(uv*2.-1.,d*2.-1.,1.);
            vec4 view=uInvProj*clip;
            vec3 pos=view.xyz/view.w;
            return pos;
        }
        float linearizeDepth(float d, float n, float f) {
            float z = d * 2.0 - 1.0;
            return (2.0 * n * f) / (f + n - z * (f - n));
        }
        void main(){
            vec2 uv = gl_FragCoord.xy / uResolution;
            float d = texture(uDepth, uv).r;

            // 天空跳过
            if (d >= 1.0) { fragColor = vec4(1.0); return; }

            vec3 pos = viewPos(uv);
            vec2 texel = 1.0 / uResolution;
            vec3 pu = viewPos(uv + vec2(texel.x, 0.0));
            vec3 pv = viewPos(uv + vec2(0.0, texel.y));
            vec3 normal = normalize(cross(pu - pos, pv - pos));

            vec3 randomVec = texture(uNoise, gl_FragCoord.xy / 4.0).rgb;
            vec3 tangent = randomVec - normal * dot(randomVec, normal);
            // 退化保护：normal 和 randomVec 平行时 tangent 会是零向量
            if (length(tangent) < 1e-4) tangent = vec3(1.0, 0.0, 0.0);
            tangent = normalize(tangent);
            vec3 bitangent = cross(normal, tangent);
            mat3 TBN = mat3(tangent, bitangent, normal);

            float occlusion = 0.0;
            for (int i = 0; i < 16; i++) {
                vec3 samplePos = pos + TBN * uKernel[i] * uRadius;
                vec4 offset = uProj * vec4(samplePos, 1.0);
                offset.xy /= offset.w;
                offset.xy = offset.xy * 0.5 + 0.5;

                // 出屏跳过
                if (offset.x < 0.0 || offset.x > 1.0 || offset.y < 0.0 || offset.y > 1.0) continue;

                float sampleDepth = viewPos(offset.xy).z;
                // 距离衰减：远处几何不该遮挡近处采样点
                float rangeCheck = smoothstep(0.0, 1.0, uRadius / abs(pos.z - sampleDepth));
                occlusion += (sampleDepth >= samplePos.z + uBias ? 1.0 : 0.0) * rangeCheck;
            }

            float ao = 1.0 - occlusion / 16.0;
            ao = mix(1.0, ao, uAOIntensity);
            // ao = pow(ao, uAOIntensity);   // 0.4 → 0.53，暗部提亮
            fragColor = vec4(vec3(ao), 1.0);
        }
    `
    needsSwap: boolean = true
    depthRT!: RenderTarget
    depthMaterial!: MeshDepthMaterial
    noiseTex!: WebGLTexture
    constructor() {
        super()
    }
    init(gl: WebGL2RenderingContext): void {
        super.init(gl)
        this.depthRT = new RenderTarget(gl, gl.drawingBufferWidth, gl.drawingBufferHeight)
        this.depthMaterial = new MeshDepthMaterial({})
        this.depthMaterial.initShader(gl)
        this.material = new Material({})
        this.material.initShader(gl, this.vertexString, this.fragString)
        this.material.uniforms.uDepth = 0;
        this.material.uniforms.uBias = 0.01;
        this.material.uniforms.uRadius = 0.1
        this.material.uniforms.uAOIntensity = 0.7
        this.material.uniforms.uResolution = [gl.drawingBufferWidth, gl.drawingBufferHeight]
        // 计算采样核
        const uKernel = this.computeKernel()
        this.material.uniforms.uKernel = uKernel;
        this.noiseTex = this.generateNoiseTex(gl)
    }
    computeKernel() {
        const kernel: number[] = []
        for (let i = 0; i < 16; i++) {
            const v = vec3.create()
            vec3.normalize(v, vec3.fromValues(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random()))
            const scale = 0.1 + 0.9 * Math.pow(i / 16, 2);
            vec3.scale(v, v, scale)
            kernel.push(...v)
        }
        return kernel
    }
    generateNoiseTex(gl: WebGL2RenderingContext): WebGLTexture {
        const noise = new Float32Array(4 * 4 * 4)

        for (let i = 0; i < 16; i++) {
            noise[i * 4] = Math.random() * 2 - 1
            noise[i * 4 + 1] = Math.random() * 2 - 1
            noise[i * 4 + 2] = 0
            noise[i * 4 + 3] = 1
        }

        const tex = gl.createTexture()
        if (!tex) throw new Error("创建 SSAO 噪声纹理失败")

        gl.bindTexture(gl.TEXTURE_2D, tex)
        gl.texImage2D(
            gl.TEXTURE_2D, 0, gl.RGBA32F, 4, 4, 0,
            gl.RGBA, gl.FLOAT, noise
        )
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT)
        gl.bindTexture(gl.TEXTURE_2D, null)

        return tex
    }
    render(ctx: PassContext): void {
        // 渲染一遍场景
        if (!ctx.renderer.camera) return
        ctx.renderer.camera.updateMatrix()
        ctx.renderer.camera.updateProjectionMatrix()
        const mvp = mat4.create()
        mat4.multiply(mvp, ctx.renderer.camera.projectionMatrix, ctx.renderer.camera.matrixWorldInverse)
        this.depthMaterial.uniforms.uMVP = mvp
        ctx.renderer.renderOverideMaterial(this.depthRT, this.depthMaterial, {
            drawBuffers: [this.gl.NONE],
            readBuffer: this.gl.NONE
        })
        this.material.uniforms.uProj = ctx.renderer.camera.projectionMatrix
        this.material.uniforms.uInvProj = ctx.renderer.camera.projectionMatrixInverse
        this.material.uniforms.uNoise = 1
        this.run({
            target: ctx.writeBuffer,
            inputs: [
                {
                    tex: this.depthRT.depthTex,
                    unit: 0
                },
                { tex: this.noiseTex, unit: 1 }
            ],
            material: this.material,
        })
        ctx.textures.set("SSAOMap", ctx.writeBuffer.colorTex)
    }
}