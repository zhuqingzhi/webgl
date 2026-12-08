import type { Camera } from "../S2/Camera"
import { RenderTarget } from "../S2/RenderTarget"

type LightShadowParams = {
    bias?: number
    enabled?: boolean
    mapSize?: [number, number]
    radius?: number
}
export class LightShadow {
    bias: number
    enabled: boolean
    mapSize: [number, number]
    radius: number
    map: RenderTarget
    gl: WebGL2RenderingContext
    camera!: Camera
    constructor(gl: WebGL2RenderingContext, options: LightShadowParams) {
        const { bias = 0.001, enabled = true, mapSize = [512, 512], radius = 0.5 } = options
        this.gl = gl
        this.bias = bias
        this.enabled = enabled
        this.mapSize = mapSize
        this.radius = radius
        this.map = new RenderTarget(gl, mapSize[0], mapSize[1])
    }
}