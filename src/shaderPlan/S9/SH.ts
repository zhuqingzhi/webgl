export const SH_COUNT = 9

// 9 个实球谐基函数（L=2），顺序：Y00, Y1-1, Y10, Y11, Y2-2, Y2-1, Y20, Y21, Y22
export function shBasis(x: number, y: number, z: number, out: Float32Array): void {
    out[0] = 0.282095
    out[1] = 0.488603 * y
    out[2] = 0.488603 * z
    out[3] = 0.488603 * x
    out[4] = 1.092548 * x * y
    out[5] = 1.092548 * y * z
    out[6] = 0.315392 * (3 * z * z - 1)
    out[7] = 1.092548 * x * z
    out[8] = 0.546274 * (x * x - y * y)
}

// 从 equirect HDR 投影出 radiance 的 SH 系数（9 × RGB = 27 个 float）
export function projectEquirectSH(hdr: { width: number; height: number; data: Float32Array }) {
    const { width: W, height: H, data } = hdr
    const sh = new Float32Array(27)
    const basis = new Float32Array(9)
    const dTheta = Math.PI / H
    const dPhi = 2 * Math.PI / W

    for (let y = 0; y < H; y++) {
        const theta = ((y + 0.5) / H) * Math.PI
        const sinT = Math.sin(theta)
        const cosT = Math.cos(theta)
        const dOmega = sinT * dTheta * dPhi        // ← 立体角，sinT 是关键

        for (let x = 0; x < W; x++) {
            const phi = (((x + 0.5) / W) - 0.5) * 2 * Math.PI
            const sx = sinT * Math.cos(phi)      // ← sin 改 cos
            const sz = -sinT * Math.sin(phi)     // ← cos 改 -sin

            shBasis(sx, cosT, sz, basis)

            const o = (y * W + x) * 3
            const r = data[o], g = data[o + 1], b = data[o + 2]
            for (let k = 0; k < 9; k++) {
                const w = basis[k] * dOmega
                sh[k * 3] += r * w
                sh[k * 3 + 1] += g * w
                sh[k * 3 + 2] += b * w
            }
        }
    }
    return sh   // radiance 系数
}

// 卷积：radiance → irradiance
export function convolveSH(sh: Float32Array): Float32Array {
    const A = [
        Math.PI, 2 * Math.PI / 3, 2 * Math.PI / 3, 2 * Math.PI / 3,
        Math.PI / 4, Math.PI / 4, Math.PI / 4, Math.PI / 4, Math.PI / 4
    ]
    const out = new Float32Array(27)
    for (let k = 0; k < 9; k++) {
        out[k * 3] = sh[k * 3] * A[k]
        out[k * 3 + 1] = sh[k * 3 + 1] * A[k]
        out[k * 3 + 2] = sh[k * 3 + 2] * A[k]
    }
    return out
}