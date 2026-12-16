import { defineStories } from '../../../src/index.ts'

export const e2e = defineStories({
  id: 'e2e',
  title: 'e2e',
  stories: {
    nested: { title: 'nested describe' },
    eachArray: { title: 'it.each with %s' },
    eachObject: { title: 'it.each with $name' },
    eachTagged: { title: 'it.each with a tagged template' },
    eachFailing: { title: 'it.each with one failing row' },
    forRows: { title: 'test.for' },
    describeEach: { title: 'describe.each' },
    template: { title: 'template literal title' },
    failing: { title: 'a failing test' },
    skipped: { title: 'a skipped test' },
    alias: { title: 'covers imported under another name' },
    viaNamespace: { title: 'stories imported as a namespace' },
    viaDefault: { title: 'stories imported as default' },
    dev: {
      title: 'spec the code does not meet yet',
      deviation: { current: 'returns 1' },
    },
  },
})

// 同じグループを別名でも export する（二重に数えないことを確かめる）
export default e2e
