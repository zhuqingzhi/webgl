export type RTFormat = "rgba8" | "rgba16f" | 'rgba32f'
export class RenderTarget {
    width: number
    height: number
    fbo: WebGLFramebuffer
    colorTex: WebGLTexture
    depthTex: WebGLTexture
    format: RTFormat
    constructor(gl: WebGL2RenderingContext, width: number, height: number, format: RTFormat = 'rgba8') {
        this.width = width
        this.height = height
        this.format = format

        const f = format === 'rgba16f' ? { internal: gl.RGBA16F, type: gl.HALF_FLOAT } :
            format === 'rgba32f' ? { internal: gl.RGBA32F, type: gl.FLOAT } :
                { internal: gl.RGBA8, type: gl.UNSIGNED_BYTE }

        this.fbo = gl.createFramebuffer()
        if (!this.fbo) throw new Error("createframebuffer failed")
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo)

        this.colorTex = gl.createTexture()
        if (!this.colorTex) throw new Error("createTexture failed")
        gl.bindTexture(gl.TEXTURE_2D, this.colorTex)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
        gl.texImage2D(gl.TEXTURE_2D, 0, f.internal, width, height, 0, gl.RGBA, f.type, null)
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.colorTex, 0)

        this.depthTex = gl.createTexture()
        gl.bindTexture(gl.TEXTURE_2D, this.depthTex)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, width, height, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null)
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.depthTex, 0)
        const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER)
        if (complete !== gl.FRAMEBUFFER_COMPLETE) {
            throw new Error("framebuffer incomplete:0x" + complete.toString(16))
        }

        gl.bindFramebuffer(gl.FRAMEBUFFER, null)
        gl.bindTexture(gl.TEXTURE_2D, null)
        gl.bindRenderbuffer(gl.RENDERBUFFER, null)
    }
    bind(gl: WebGL2RenderingContext) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo)
        gl.viewport(0, 0, this.width, this.height)
    }
    unbind(gl: WebGL2RenderingContext) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null)
        gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
    }
    setSize(gl: WebGL2RenderingContext, width: number, height: number) {
        this.width = width
        this.height = height
        gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
    }
}

export class CubeRenderTarget {
    handle!: WebGLTexture
    fbo!: WebGLFramebuffer
    size: number
    maxMip: number
    format: RTFormat
    constructor(size: number, maxMip: number = 1, format: RTFormat = 'rgba16f') {
        this.size = size
        this.maxMip = maxMip
        this.format = format
    }
    init(gl: WebGL2RenderingContext) {
        if (this.fbo) return
        if (!gl.getExtension("EXT_color_buffer_float")) {
            throw new Error("需要ext_color_buffer_float才能渲染到rgba16f")
        }
        const f = this.format === 'rgba32f' ? { internal: gl.RGBA32F, type: gl.FLOAT } : { internal: gl.RGBA16F, type: gl.HALF_FLOAT }

        this.handle = gl.createTexture()
        gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.handle)

        for (let mip = 0; mip < this.maxMip; mip++) {
            const s = Math.max(1, this.size >> mip)
            for (let i = 0; i < 6; i++) {
                gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, mip, f.internal, s, s, 0, gl.RGBA, f.type, null)
            }
        }
        gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAX_LEVEL, this.maxMip - 1)
        gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, this.maxMip > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
        gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
        gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE)

        this.fbo = gl.createFramebuffer()

        gl.bindTexture(gl.TEXTURE_CUBE_MAP, null)

    }
    bindFace(gl: WebGL2RenderingContext, face: number): void
    bindFace(gl: WebGL2RenderingContext, face: number, mip: number): void
    bindFace(gl: WebGL2RenderingContext, face: number, mip?: number) {
        const m = mip || 0
        const s = Math.max(1, this.size >> m)
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo)
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0,
            gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, this.handle, m)
        gl.viewport(0, 0, s, s)
        const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER)
        if (status !== gl.FRAMEBUFFER_COMPLETE) {
            throw new Error("bindFace不完成：" + status)
        }
    }
    unbind(gl: WebGL2RenderingContext) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null)
        gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
    }
}