import { DEFAULT_CODE } from './languages.js'

export const projectKey = 'ide.project.java'

export function javaName(value) {
  const base = value.trim().replace(/\.java$/i, '')
  return /^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(base) ? base + '.java' : ''
}

function declarations(text) {
  return text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"/g, ' ')
}

export function inferredName(text) {
  const type = declarations(text).match(/\bpublic\s+(?:(?:abstract|final|strictfp)\s+)*(?:class|interface|enum)\s+([\p{L}\p{N}_$]+)/u)
  return type ? type[1] + '.java' : 'Main.java'
}

function hasMain(file) {
  return /\bvoid\s+main\s*\(/.test(declarations(file.text))
}

export function entryClass(files, preferred = 'Main.java') {
  const candidates = files.filter(hasMain)
  const entry = candidates.find(file => file.name === preferred)
    || candidates.find(file => file.name === 'Main.java') || candidates[0] || files[0]
  const pkg = declarations(entry.text).match(/\bpackage\s+([\p{L}\p{N}_$.]+)\s*;/u)
  return (pkg ? pkg[1] + '.' : '') + entry.name.slice(0, -5)
}

export function newProject(text = DEFAULT_CODE.java, name = '') {
  return { files: [{ name: name || inferredName(text), text }], active: 0, main: '', autoName: !name }
}

export function readProject() {
  const saved = localStorage.getItem(projectKey)
  if (saved) return JSON.parse(saved)
  return newProject(localStorage.getItem('ide.code.java') ?? DEFAULT_CODE.java,
    javaName(localStorage.getItem('ide.filename.java') || ''))
}

export function importJava(project, files) {
  // 打开带入口的程序时，避免初始 Hello World 抢占入口。
  if (project.autoName && project.files[0].text === DEFAULT_CODE.java &&
      files.some(hasMain)) {
    project.files = []
  }
  for (const file of files) {
    const index = project.files.findIndex(item => item.name === file.name)
    if (index < 0) project.files.push(file)
    else project.files[index] = file
  }
  project.active = project.files.findIndex(item => item.name === files[0].name)
  project.autoName = false
}
