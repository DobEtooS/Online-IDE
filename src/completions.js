import { acceptCompletion, snippetCompletion, startCompletion } from '@codemirror/autocomplete'
import { EditorState, Prec } from '@codemirror/state'
import { syntaxTree } from '@codemirror/language'
import { keymap } from '@codemirror/view'

function words(list, type) {
  return list.split(' ').map(label => ({ label, type }))
}

function template(label, code) {
  return snippetCompletion(code, { label, type: 'snippet', detail: '代码片段' })
}

const common = words('break case char const continue default do double else enum float for if int long return short static switch void while', 'keyword')
const java = [
  ...common,
  ...words('abstract assert boolean byte catch class extends false final finally implements import instanceof interface native new null package private protected public strictfp super synchronized this throw throws transient true try volatile', 'keyword'),
  ...words('String System Integer Double Boolean Object Math Scanner ArrayList HashMap List Map Set Arrays Collections StringBuilder Exception Override', 'class'),
  template('sout', 'System.out.println(${});'),
  template('System.out.println', 'System.out.println(${});'),
  template('main', 'public static void main(String[] args) {\n\t${}\n}'),
  template('fori', 'for (int ${i} = 0; ${i} < ${n}; ${i}++) {\n\t${}\n}'),
]
const c = [
  ...common,
  ...words('auto bool extern inline register restrict signed sizeof struct typedef union unsigned volatile', 'keyword'),
  ...words('printf scanf puts getchar malloc free strlen strcpy memcpy fopen fclose', 'function'),
  template('main', 'int main(void) {\n\t${}\n\treturn 0;\n}'),
]
const cpp = [...c, ...words('class constexpr delete false friend namespace new nullptr operator override private protected public static_cast template this throw true try typename using virtual', 'keyword'),
  ...words('std cout cin endl string vector map set pair sort push_back size begin end', 'variable')]
const outputMethods = words('println print printf flush', 'method')
outputMethods[0].boost = 5
const members = {
  System: words('out err in currentTimeMillis exit', 'property'),
  'System.out': outputMethods,
  'System.err': outputMethods,
  Math: words('abs ceil floor max min pow random round sqrt sin cos log PI', 'method'),
}
const pythonMembers = words('append extend pop insert remove reverse sort split join strip replace lower upper items keys values get add read write close', 'method')
const javaMembers = words('equals toString hashCode getClass length substring charAt split trim size add get set remove nextLine nextInt hasNext', 'method')

export function editorCompletions(props) {
  function complete(context) {
    const { state, pos, explicit } = context
    const node = syntaxTree(state).resolveInner(pos, -1)
    if (/Comment|String|CharacterLiteral/.test(node.name)) return null
    const token = context.matchBefore(/[\p{L}\p{N}_$]*/u)
    if (!token) return null
    const prefix = state.sliceDoc(Math.max(0, token.from - 80), token.from)
    const receiver = prefix.match(/([\w$.]+)\.$/)?.[1]
    if (!explicit && !token.text && !receiver && !prefix.endsWith('::')) return null
    if (props.language === 'python') {
      return receiver ? { from: token.from, options: pythonMembers } : null
    }

    const isJava = props.language === 'java'
    if (isJava && Object.hasOwn(members, receiver)) {
      return { from: token.from, options: members[receiver], validFor: /^\w*$/ }
    }
    const base = isJava ? (receiver ? javaMembers : java) : props.isC ? c : cpp
    const options = new Map(base.map(item => [item.label, item]))
    const sources = isJava ? props.files : [{ text: state.doc.toString() }]
    const keywords = new Set((isJava ? java : cpp).filter(item => item.type === 'keyword').map(item => item.label))
    for (const file of sources) {
      if (options.size >= 500) break
      const text = file.text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"/g, ' ')
      for (const match of text.matchAll(/([\p{L}_$][\p{L}\p{N}_$]*)(\s*\()?/gu)) {
        const label = match[1]
        if (options.has(label) || label === token.text || (receiver && (!match[2] || keywords.has(label) || /^[A-Z]/.test(label)))) continue
        const type = match[2] ? 'method' : /^[A-Z]/.test(label) ? 'class' : 'variable'
        options.set(label, { label, type, detail: file.name })
        if (options.size >= 500) break
      }
    }
    return { from: token.from, options: [...options.values()], validFor: /^[\p{L}\p{N}_$]*$/u }
  }
  return [
    EditorState.languageData.of(() => [{ autocomplete: complete }]),
    Prec.highest(keymap.of([
      { key: 'Tab', run: acceptCompletion },
      { key: 'Alt-/', run: startCompletion },
    ])),
  ]
}
