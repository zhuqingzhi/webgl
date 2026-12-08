import { mat4, vec4 } from "gl-matrix"
import { Object3D } from "./Object3D"
import { LightShadow } from "../S8/LightShadow"
import { OrthographicCamera } from "./Camera"

export class Light extends Object3D {
    color?: vec4
    intensity?: number
    constructor(color?: vec4, intensity?: number) {
        super()
        this.type = "Light"
        this.color = color
        this.intensity = intensity
    }
}

export class SpotLight extends Light {
    target!: Object3D
    constructor(color?: vec4, intensity?: number) {
        super(color, intensity)
        this.type = "SpotLight"
    }
}

export class DirectionalLight extends Light {
    target!: Object3D
    shadow!: LightShadow
    MVP!: mat4
    constructor(color?: vec4, intensity?: number) {
        super(color, intensity)
        this.type = "DirectionalLight"
    }
    init(gl: WebGL2RenderingContext) {
        this.shadow = new LightShadow(gl, {})
        const width = 20, height = 30;
        this.shadow.camera = new OrthographicCamera(-width / 2, width / 2, height / 2, -height / 2, 0.1, 100)
    }
    updateMatrix(): void {
        super.updateMatrix()
        this.target.updateMatrix()
        this.shadow.camera.target = this.target.position
        this.shadow.camera.position = this.position
        this.shadow.camera.updateMatrix()
        this.shadow.camera.updateProjectionMatrix()
        this.computeMVPMatrix()
    }
    computeMVPMatrix() {
        this.MVP = mat4.create()
        mat4.multiply(this.MVP, this.shadow.camera.projectionMatrix, this.shadow.camera.matrixWorldInverse)
    }
}

export class AmbientLight extends Light {
    constructor(color?: vec4, intensity?: number) {
        super(color, intensity)
        this.type = "AmbientLight"
    }
}