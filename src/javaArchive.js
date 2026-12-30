import { unzipSync } from 'fflate'
import { entryClass, javaName } from './javaProject.js'

export function decodeSource(bytes) {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  if (text.includes('\0')) throw new Error('无效的源文件')
  return text
}

export async function readJavaArchive(file) {
  if (file.size > 20 * 1024 * 1024) throw new Error('请选择不超过 20 MB 的 ZIP 文件')
  const names = new Set()
  let total = 0
  let problem = ''
  let contents
  try {
    contents = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter({ name, originalSize, size, compression }) {
        const parts = name.split(/[\\/]/)
        const base = parts.at(-1)
        if (!/\.java$/i.test(base) || parts.includes('__MACOSX') || base.startsWith('._')) return false
        const source = javaName(base)
        total += compression === 0 ? size : originalSize
        if (!source) problem = 'ZIP 中有无效的 Java 文件名：' + base
        else if (names.has(source)) problem = 'ZIP 中有同名文件，请先重命名：' + source
        else if (names.size >= 100 || total > 4 * 1024 * 1024) problem = 'ZIP 最多载入 100 个 Java 文件，源码总大小不超过 4 MB'
        if (problem) throw new Error(problem)
        names.add(source)
        return true
      },
    })
  } catch {
    throw new Error(problem || '无法解压，请选择完整、未加密的 ZIP 文件')
  }
  if (!names.size) throw new Error('ZIP 中没有找到 .java 源文件')
  const files = Object.entries(contents).map(([path, bytes]) => {
    const name = javaName(path.split(/[\\/]/).pop())
    try {
      return { name, text: decodeSource(bytes) }
    } catch {
      throw new Error(name + ' 无法读取，请使用 UTF-8 编码')
    }
  })
  const entry = entryClass(files, file.name.replace(/\.zip$/i, '.java'))
  const active = files.findIndex(item => item.name === entry.split('.').pop() + '.java')
  return { files, active, main: entry === entryClass(files) ? '' : entry, autoName: false }
}
