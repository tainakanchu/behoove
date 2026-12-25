import { defineStories } from '../../../src/index.ts'

export const rs = defineStories({
  id: 'rs',
  title: 'cargo',
  stories: {
    nested: { title: 'nested inline modules' },
    byPath: { title: 'a module loaded with #[path]' },
    failing: { title: 'a failing test' },
    ignored: { title: 'an ignored test' },
    panics: { title: 'a test that checks a panic' },
    dev: {
      title: 'spec the code does not meet yet',
      deviation: { current: 'charges 500 at exactly 5000' },
    },
    perOs: { title: 'one test per OS' },
    names: { title: 'raw identifiers and non-ASCII names' },
    integration: { title: 'tests/ and a module shared by it' },
    reexec: { title: 'a test that runs its own executable again' },
    unlinked: { title: 'has no test' },
  },
})
