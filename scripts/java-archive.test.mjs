import assert from 'node:assert/strict'
import test from 'node:test'
import { strToU8, zipSync } from 'fflate'
import { readJavaArchive } from '../src/javaArchive.js'

function archive(entries, name = 'project.zip') {
  const data = Object.fromEntries(Object.entries(entries).map(([path, text]) =>
    [path, typeof text === 'string' ? strToU8(text) : text]))
  return new File([zipSync(data)], name)
}

test('载入嵌套源码，保留中文并跳过非源码和 macOS 元数据', async () => {
  const project = await readJavaArchive(archive({
    'src/动物.java': 'public class 动物 {}',
    'src/Main.java': 'public class Main { public static void main(String[] args) {} }',
    '__MACOSX/src/._Main.java': new Uint8Array([0]),
    'README.md': 'demo',
  }))
  assert.deepEqual(project.files.map(file => file.name), ['动物.java', 'Main.java'])
  assert.equal(project.files[0].text, 'public class 动物 {}')
  assert.equal(project.active, 1)
})

test('多个入口优先使用导出时的主类名', async () => {
  const project = await readJavaArchive(archive({
    'Main.java': 'class Main { public static void main(String[] args) {} }',
    'Demo.java': 'package lesson; public class Demo { public static void main(String[] args) {} }',
  }, 'Demo.zip'))
  assert.equal(project.main, 'lesson.Demo')
  assert.equal(project.active, 1)
})

test('拒绝无效、重名及超限的源码包', async () => {
  await assert.rejects(readJavaArchive(new File(['broken'], 'bad.zip')), /无法解压/)
  await assert.rejects(readJavaArchive(archive({ 'README.md': '' })), /没有找到/)
  await assert.rejects(readJavaArchive(archive({ 'a/A.java': '', 'b/A.java': '' })), /同名/)
  await assert.rejects(readJavaArchive(archive({ 'A.java': new Uint8Array([255]) })), /UTF-8/)
  await assert.rejects(readJavaArchive(archive({ 'A.java': new Uint8Array(4194305) })), /4 MB/)
})
