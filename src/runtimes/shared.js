// 运行时模块共享工具：与 Java 桥接对齐的协议常量与 UTF-8 安全的 Base64。
export const SEPARATOR = '\u0001'
export const EOF_TOKEN = '\u0000__EOF__'
export const STOP_TOKEN = '\u0000__STOP__'

export function b64encode(text) {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary)
}

export function b64decode(b64) {
  const binary = atob(b64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return new TextDecoder().decode(bytes)
}
