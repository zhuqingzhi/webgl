export interface HdrImageData {
    width: number
    height: number
    data: Float32Array
}

export class HDRLoader {

    parse(buffer: ArrayBuffer): HdrImageData {
        const view = new Uint8Array(buffer)
        const decoder = new TextDecoder()
        let pos = 0

        const readLine = (): string => {
            const start = pos
            while (pos < view.length && view[pos] !== 0x0a) pos++
            const line = decoder.decode(view.subarray(start, pos))
            pos++          // 跳过 \n
            return line
        }

        // ① 魔数
        const magic = readLine()
        if (!magic.startsWith('#?')) {
            throw new Error(`不是 Radiance HDR 文件：${magic}`)
        }

        // ② 头信息
        let format = ''
        while (true) {
            const line = readLine()
            if (line === '') break
            if (line.startsWith('FORMAT=')) format = line.slice(7).trim()
        }
        if (format !== '32-bit_rle_rgbe') {
            throw new Error(`不支持的 HDR 格式：${format || '(空)'}`)
        }

        // ③ 分辨率行
        const resLine = readLine()
        const m = resLine.match(/^([+-])Y\s+(\d+)\s+([+-])X\s+(\d+)$/)
        if (!m) {
            throw new Error(`无法解析分辨率行：${resLine}`)
        }
        const flipY = m[1] === '+'
        const flipX = m[3] === '-'
        const height = parseInt(m[2], 10)
        const width = parseInt(m[4], 10)

        // ④ 像素数据 → RGBE
        const rgbe = new Uint8Array(width * height * 4)

        for (let y = 0; y < height; y++) {
            if (pos + 4 > view.length) {
                throw new Error(`第 ${y} 行数据不完整`)
            }
            const b0 = view[pos], b1 = view[pos + 1], b2 = view[pos + 2], b3 = view[pos + 3]
            const scanlineWidth = (b2 << 8) | b3

            if (b0 === 2 && b1 === 2 && scanlineWidth === width && width >= 8 && width < 32768) {
                // new RLE
                pos += 4
                for (let c = 0; c < 4; c++) {
                    let x = 0
                    while (x < width) {
                        let count = view[pos++]
                        const base = y * width * 4 + c
                        if (count > 128) {
                            count -= 128
                            const val = view[pos++]
                            for (let i = 0; i < count; i++) {
                                rgbe[base + (x + i) * 4] = val
                            }
                        } else {
                            for (let i = 0; i < count; i++) {
                                rgbe[base + (x + i) * 4] = view[pos++]
                            }
                        }
                        x += count
                    }
                    if (x !== width) {
                        throw new Error(`第 ${y} 行通道 ${c} RLE 长度错位：${x} != ${width}`)
                    }
                }
            } else {
                // flat RGBE
                for (let x = 0; x < width; x++) {
                    const o = (y * width + x) * 4
                    rgbe[o] = view[pos++]
                    rgbe[o + 1] = view[pos++]
                    rgbe[o + 2] = view[pos++]
                    rgbe[o + 3] = view[pos++]
                }

            }
        }
        if (pos !== view.length) {
            console.warn(`HDR 未完全消费：${pos} / ${view.length}，剩余 ${view.length - pos} 字节`)
        }

        // ⑤ RGBE → float
        const data = new Float32Array(width * height * 3)
        for (let i = 0; i < width * height; i++) {
            const r = rgbe[i * 4]
            const g = rgbe[i * 4 + 1]
            const b = rgbe[i * 4 + 2]
            const e = rgbe[i * 4 + 3]

            if (e === 0) continue    // data 已经是 0

            const f = Math.pow(2, e - 136)
            data[i * 3] = (r + 0.5) * f
            data[i * 3 + 1] = (g + 0.5) * f
            data[i * 3 + 2] = (b + 0.5) * f
        }

        // ⑥ 翻转（按分辨率行的符号）
        if (flipY || flipX) {
            const flipped = new Float32Array(data.length)
            for (let y = 0; y < height; y++) {
                const sy = flipY ? height - 1 - y : y
                for (let x = 0; x < width; x++) {
                    const sx = flipX ? width - 1 - x : x
                    const src = (sy * width + sx) * 3
                    const dst = (y * width + x) * 3
                    flipped[dst] = data[src]
                    flipped[dst + 1] = data[src + 1]
                    flipped[dst + 2] = data[src + 2]
                }
            }
            return { width, height, data: flipped }
        }

        return { width, height, data }
    }
    load(url: string, onload: (data: HdrImageData) => void) {
        fetch(url).then(async data => {
            const buffer = await data.arrayBuffer()
            const parsed = this.parse(buffer)
            onload(parsed)
        }).catch(e => {
            console.error("加载错误：", e)
        })
    }
    toCanvas(hdr: HdrImageData): HTMLCanvasElement {
        const canvas = document.createElement('canvas')
        canvas.width = hdr.width
        canvas.height = hdr.height
        const ctx = canvas.getContext('2d')!
        const img = ctx.createImageData(hdr.width, hdr.height)

        for (let i = 0; i < hdr.width * hdr.height; i++) {
            for (let c = 0; c < 3; c++) {
                let v = hdr.data[i * 3 + c]
                v = v / (1 + v)              // Reinhard
                v = Math.pow(v, 1 / 2.2)     // gamma
                img.data[i * 4 + c] = Math.min(255, Math.round(v * 255))
            }
            img.data[i * 4 + 3] = 255
        }
        ctx.putImageData(img, 0, 0)
        return canvas
    }
}