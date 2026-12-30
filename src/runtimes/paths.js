// Vite 在生产构建时将版本前缀直接写入前端，无需额外请求清单。
export const runtimes = import.meta.env.DEV ? { python: '', clang: '', java: '' } : __RUNTIMES__
