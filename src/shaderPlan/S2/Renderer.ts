import { vec3 } from "gl-matrix"
import { EFFECT_MAP, MAX_LIGHTS } from "./Constants"
import type { Mesh, Object3D } from "./Object3D"
import type { AmbientLight, DirectionalLight, SpotLight } from "./Light"
import { colorToLinear, isMesh } from "./utils"
import { CompositeMaterial, Material, MeshDepthMaterial, MeshStandardMaterial, PostProcessMaterial, type MeshPhongMaterial } from "./Materials"
import { RenderTarget } from "./RenderTarget"
import type { Camera } from "./Camera"
import type { PassContext } from "./Pass"

type RendererParamType = {
    el?: HTMLCanvasElement
}

type PassInputs = {
    tex: WebGLTexture,
    unit: number
}

/* 
颜色管线
纹理采样：srgb8_alpha8->硬件解码->linear
材质颜色：colorToLinear()->linear
光照计算：linear
写入renderTarget:rgba16F，值可超过1.
亮部提取：阈值在Linear，1.0纯白
高斯模糊：linear空间，不能clamp
色调映射：Linear->[0,1]
srgb编码：伽马校正，linearToSrgb
输出到屏幕：srgb 8位
*/

// 渲染循环，切换program，遍历material的uniforms上传数据，脏标记
export class Renderer {
    shaderMap: Set<WebGLShader> = new Set()
    gl: WebGL2RenderingContext
    camera!: Camera
    scene!: Object3D[]
    time!: number
    private startTime: number
    private depthMaterial: MeshDepthMaterial
    constructor(params: RendererParamType) {
        if (!params.el) {
            params.el = document.createElement("canvas")
        }
        const context = params.el.getContext("webgl2", {
            preserveDrawingBuffer: true,
        })
        if (!context) {
            throw new Error("未获取到context")
        }
        this.gl = context
        /* const gl = context;

        console.log("片元着色器:", gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS));
        console.log("顶点着色器:", gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS));
        console.log("两个阶段合计:", gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS)); */
        const floatExt = this.gl.getExtension("EXT_color_buffer_float")
        if (!floatExt) {
            console.warn('[Renderer] EXT_color_buffer_float 不可用，将回退 LDR')
        }
        this.startTime = performance.now()
        this.depthMaterial = new MeshDepthMaterial({});
        this.depthMaterial.initShader(this.gl)
    }
    render(list: Object3D[], camera: Camera): void
    render(list: Object3D[], camera: Camera, textures: PassContext['textures']): void
    render(list: Object3D[], camera: Camera, textures?: PassContext['textures']) {
        this.time = performance.now() - this.startTime
        this.camera = camera
        this.scene = list
        this.gl.clearColor(0, 0, 0, 1)
        this.gl.clear(this.gl.COLOR_BUFFER_BIT | this.gl.DEPTH_BUFFER_BIT)
        this.gl.enable(this.gl.CULL_FACE)
        this.gl.cullFace(this.gl.BACK)
        this.camera.updateMatrix()
        this.camera.updateProjectionMatrix()
        const spotLights = this.scene.filter(o => o.type === 'SpotLight') as SpotLight[]
        const ambientLight = this.scene.find(o => o.type === 'AmbientLight') as AmbientLight
        const directionalLights = this.scene.filter(o => o.type === 'DirectionalLight') as DirectionalLight[]


        spotLights.forEach(l => l.updateMatrix())
        directionalLights.forEach(l => {
            l.updateMatrix()
            l.target?.updateMatrix()
        });

        // 保存状态
        const prevDrawBuffer = this.gl.getParameter(this.gl.DRAW_FRAMEBUFFER_BINDING)
        const prevReadBuffer = this.gl.getParameter(this.gl.READ_FRAMEBUFFER_BINDING)
        const prevViewPort = this.gl.getParameter(this.gl.VIEWPORT)
        // 遍历可投影灯光，更新深度图
        directionalLights.forEach(light => {
            this.depthMaterial.uniforms.uMVP = light.MVP
            this.renderOverideMaterial(light.shadow.map, this.depthMaterial, {
                drawBuffers: [this.gl.NONE],
                readBuffer: this.gl.NONE
            })

        })
        this.gl.bindFramebuffer(this.gl.DRAW_FRAMEBUFFER, prevDrawBuffer)
        this.gl.bindFramebuffer(this.gl.READ_FRAMEBUFFER, prevReadBuffer)
        this.gl.viewport(...prevViewPort)
        this.clearTextureUnits()
        for (let i = 0; i < this.scene.length; i++) {
            const mesh = this.scene[i];
            if (isMesh(mesh)) {
                // 资源
                mesh.material.initShader(this.gl)

                mesh.geometry.vao = mesh.geometry.init(this.gl, mesh.material.program)
                // 计算
                mesh.updateMatrix()
                // 注入
                this.injectFrameUniforms(mesh)
                this.injectAmbientLightUniforms(mesh, ambientLight)
                this.injectDirectLightUniforms(mesh, directionalLights)
                this.injectSpotLightUniforms(mesh, spotLights)
                let texUnit = this.injectMaterialUniforms(mesh)
                // 上传平行光阴影参数
                const shadowMapUnits = new Int32Array(directionalLights.length)
                directionalLights.forEach((light, lightIndex) => {
                    light.updateMatrix()
                    mesh.material.uniforms[`uDirectionalLightShadow[${lightIndex}].enabled`] = light.shadow.enabled
                    mesh.material.uniforms[`uDirectionalLightShadow[${lightIndex}].bias`] = light.shadow.bias
                    mesh.material.uniforms[`uDirectionalLightShadow[${lightIndex}].mapSize`] = light.shadow.mapSize
                    mesh.material.uniforms[`uDirectionalLightShadow[${lightIndex}].radius`] = light.shadow.radius
                    mesh.material.uniforms[`uDirectionalLightShadow[${lightIndex}].enabled`] = light.shadow.enabled
                    this.gl.activeTexture(this.gl.TEXTURE0 + texUnit)
                    this.gl.bindTexture(this.gl.TEXTURE_2D, light.shadow.map.depthTex)
                    mesh.material.uniforms[`uDirectionalLightShadow[${lightIndex}].lightMVP`] = light.MVP
                    shadowMapUnits[lightIndex] = texUnit
                    texUnit++
                })
                mesh.material.uniforms[`uDirectionalLightShadowMap`] = shadowMapUnits
                // 注入SSAO
                if (textures?.get("SSAOMap")) {
                    this.gl.activeTexture(this.gl.TEXTURE0 + texUnit)
                    this.gl.bindTexture(this.gl.TEXTURE_2D, textures.get("SSAOMap")!)
                    mesh.material.uniforms.uSSAOMap = texUnit++
                }

                this.renderMesh(mesh)
            }
        }
        this.clearTextureUnits()
    }
    renderOverideMaterial(RT: RenderTarget, overideMaterial: Material, opts?: {
        drawBuffers: number[],
        readBuffer: number
    }) {
        RT.bind(this.gl)
        if (opts?.drawBuffers !== undefined)
            this.gl.drawBuffers(opts.drawBuffers);
        if (opts?.readBuffer !== undefined)
            this.gl.readBuffer(opts.readBuffer)
        this.gl.enable(this.gl.DEPTH_TEST)
        this.gl.clearDepth(1)
        this.gl.clear(this.gl.DEPTH_BUFFER_BIT)
        for (let i = 0; i < this.scene.length; i++) {
            const mesh = this.scene[i];
            if (isMesh(mesh)) {
                mesh.updateMatrix()
                this.gl.useProgram(overideMaterial.program)
                mesh.geometry.vao = mesh.geometry.init(this.gl, overideMaterial.program)
                overideMaterial.uniforms.uModel = mesh.worldMatrix
                overideMaterial.uploadUniforms(this.gl)
                this.gl.bindVertexArray(mesh.geometry.vao)
                this.gl.drawElements(this.gl.TRIANGLES, mesh.geometry.indices.length, this.gl.UNSIGNED_SHORT, 0)
            }
        }
        RT.unbind(this.gl)
    }

    private clearTextureUnits() {
        for (let i = 0; i < 16; i++) {
            this.gl.activeTexture(this.gl.TEXTURE0 + i)
            this.gl.bindTexture(this.gl.TEXTURE_2D, null)
        }
    }


    private injectSpotLightUniforms(mesh: Mesh, spotLights: SpotLight[]) {
        const pos = mesh.material.uniforms.uLightPosition as Float32Array
        const col = mesh.material.uniforms.uLightColor as Float32Array
        const intens = mesh.material.uniforms.uLightIntensity as Float32Array

        const count = Math.min(spotLights.length, MAX_LIGHTS)

        // 先清零（可选：只清尾部）
        pos.fill(0)
        col.fill(0)
        intens.fill(0)

        for (let i = 0; i < count; i++) {
            const l = spotLights[i]
            const base = i * 3

            pos[base] = l.worldMatrix[12]
            pos[base + 1] = l.worldMatrix[13]
            pos[base + 2] = l.worldMatrix[14]

            const c = colorToLinear(l.color ?? [1, 1, 1])
            col[base] = c[0]
            col[base + 1] = c[1]
            col[base + 2] = c[2]

            intens[i] = l.intensity ?? 1
        }

        mesh.material.uniforms.uLightCount = count
    }
    private injectAmbientLightUniforms(mesh: Mesh, ambientLight: AmbientLight) {
        if (ambientLight) {
            mesh.material.uniforms.uAmbientColor = vec3.scale(
                vec3.create(),
                colorToLinear(ambientLight.color ?? [1, 1, 1]),
                ambientLight.intensity ?? 1,
            )
        }
    }
    private injectDirectLightUniforms(mesh: Mesh, directionalLights: DirectionalLight[]) {
        const dir = mesh.material.uniforms.uDirectLightDirection as Float32Array
        const col = mesh.material.uniforms.uDirectLightColor as Float32Array
        const intens = mesh.material.uniforms.uDirectLightIntensity as Float32Array

        const count = Math.min(directionalLights.length, MAX_LIGHTS)

        // 先清零（可选：只清尾部）
        dir.fill(0)
        col.fill(0)
        intens.fill(0)

        for (let i = 0; i < count; i++) {
            const l = directionalLights[i]
            const base = i * 3

            const target = l.target
            const lightWorldPos = vec3.fromValues(l.worldMatrix[12], l.worldMatrix[13], l.worldMatrix[14])
            const targetWorldPos = vec3.fromValues(target.worldMatrix[12], target.worldMatrix[13], target.worldMatrix[14])
            const lightDir = vec3.create()
            vec3.subtract(lightDir, lightWorldPos, targetWorldPos)
            vec3.normalize(lightDir, lightDir)

            dir[base] = lightDir[0]
            dir[base + 1] = lightDir[1]
            dir[base + 2] = lightDir[2]

            const c = colorToLinear(l.color ?? [1, 1, 1])
            col[base] = c[0]
            col[base + 1] = c[1]
            col[base + 2] = c[2]

            intens[i] = l.intensity ?? 1
        }
        mesh.material.uniforms.uDirLightCount = count

    }

    private injectFrameUniforms(mesh: Mesh) {
        // 注入视图矩阵，投影矩阵
        mesh.material.uniforms.viewMatrix = this.camera.matrixWorldInverse
        mesh.material.uniforms.projectionMatrix = this.camera.projectionMatrix
        mesh.material.uniforms.modelMatrix = mesh.worldMatrix
        mesh.material.uniforms.normalMatrix = mesh.normalMatrix
        mesh.material.uniforms.uCameraPos = this.camera.position
        mesh.material.uniforms.uTime = this.time
        mesh.material.uniforms.uResolution = [this.gl.drawingBufferWidth, this.gl.drawingBufferHeight]
    }
    private injectMaterialUniforms(mesh: Mesh) {
        mesh.material.syncUniforms()
        const mat = mesh.material as MeshStandardMaterial
        let unit = 0

        if (mat.map) {
            mat.map.init(this.gl, unit)
            mat.map.bind(this.gl, unit)
            mat.uniforms['uHasMap'] = true
        } else {
            mat.uniforms['uHasMap'] = false
        }
        mat.uniforms['uTexture'] = unit++

        if (!!mat.envMap) {
            this.gl.activeTexture(this.gl.TEXTURE0 + unit)
            this.gl.bindTexture(this.gl.TEXTURE_CUBE_MAP, mat.envMap)
        }
        mat.uniforms['uEnvMap'] = unit++
        mat.uniforms['uHasEnvMap'] = !!mat.envMap

        if (!!mat.irradianceMap) {
            this.gl.activeTexture(this.gl.TEXTURE0 + unit)
            this.gl.bindTexture(this.gl.TEXTURE_CUBE_MAP, mat.irradianceMap)
        }
        mat.uniforms['uHasIrradianceMap'] = !!mat.irradianceMap
        mat.uniforms['uIrradianceMap'] = unit++

        if (!!mat.prefilteredMap) {
            this.gl.activeTexture(this.gl.TEXTURE0 + unit)
            this.gl.bindTexture(this.gl.TEXTURE_CUBE_MAP, mat.prefilteredMap)
        }
        mat.uniforms['uHasPrefilteredMap'] = !!mat.prefilteredMap
        mat.uniforms['uPrefilteredMap'] = unit++

        if (mat.brdfLUT) {
            this.gl.activeTexture(this.gl.TEXTURE0 + unit)
            this.gl.bindTexture(this.gl.TEXTURE_2D, mat.brdfLUT)
        }
        mat.uniforms['uHasBrdfLUT'] = !!mat.brdfLUT
        mat.uniforms['uBrdfLUT'] = unit++

        if (mat.normalMap) {
            mat.normalMap.init(this.gl, unit)
            mat.normalMap.bind(this.gl, unit)
        }
        mat.uniforms['uHasNormalMap'] = !!mat.normalMap
        mat.uniforms['uNormalMap'] = unit++
        return unit
    }
    renderMesh(mesh: Mesh) {

        //绑定
        this.gl.useProgram(mesh.material.program)
        this.gl.bindVertexArray(mesh.geometry.vao)

        // 上传
        mesh.material.uploadUniforms(this.gl)

        // 绘制
        this.gl.drawElements(this.gl.TRIANGLES, mesh.geometry.indices.length, this.gl.UNSIGNED_SHORT, 0)
        this.gl.bindVertexArray(null)
    }
}

