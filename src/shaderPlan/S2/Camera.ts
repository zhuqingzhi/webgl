import { mat4, vec3 } from "gl-matrix"
import { Object3D } from "./Object3D"

// 视图矩阵，投影矩阵
export class Camera extends Object3D {
    target: vec3 = vec3.fromValues(0, 0, 0)
    matrixWorldInverse!: mat4
    projectionMatrix!: mat4
    projectionMatrixInverse!: mat4
    position: vec3 = vec3.fromValues(1, 1, 1)
    needUpdateProjectionMatrix: boolean = false
    needUpdateMatrix: boolean = false
    constructor() {
        super()
        this.type = "Camera"
        this.cameraMatrixFromPositionTarget()
    }
    setPosition(position: vec3) {
        this.position = position
        this.needUpdateMatrix = true
    }
    lookAt(target: vec3) {
        this.target = target
    }
    cameraMatrixFromPositionTarget() {
        const target = this.target
        const position = this.position
        const up = [0, 1, 0]

        const z = vec3.normalize(vec3.create(), vec3.sub(vec3.create(), position, target))
        const x = vec3.normalize(vec3.create(), vec3.cross(vec3.create(), up, z))
        const y = vec3.normalize(vec3.create(), vec3.cross(vec3.create(), z, x))

        const mat = mat4.fromValues(x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, position[0], position[1], position[2], 1)
        this.matrix = mat
        this.updateWorldMatrix()
        this.matrixWorldInverse = mat4.invert(mat4.create(), this.worldMatrix)!
    }
    updateMatrix() {
        this.cameraMatrixFromPositionTarget()
    }
    updateProjectionMatrix() {

    }
}

export class PerspectiveCamera extends Camera {
    fov: number
    aspect: number
    near: number
    far: number

    constructor(fov: number, aspect: number, near: number, far: number) {
        super()
        this.fov = fov
        this.aspect = aspect
        this.near = near
        this.far = far
        this.type = 'PerspectiveCamera'
    }
    updateProjectionMatrix(): void {
        this.projectionMatrix = mat4.create()
        const { fov, aspect, near, far } = this
        mat4.perspective(this.projectionMatrix, fov, aspect, near, far)
        this.projectionMatrixInverse = mat4.invert(mat4.create(), this.projectionMatrix)!
    }
}

export class OrthographicCamera extends Camera {
    constructor(public left: number, public right: number, public top: number, public bottom: number, public near: number, public far: number) {
        super()
    }
    updateProjectionMatrix(): void {
        this.projectionMatrix = mat4.create()
        const { left, right, top, bottom, near, far } = this
        mat4.ortho(this.projectionMatrix, left, right, bottom, top, near, far)
        this.projectionMatrixInverse = mat4.invert(mat4.create(), this.projectionMatrix)!
    }
}