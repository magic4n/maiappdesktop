export * as WebSearchExa from "./exa.js"

import { Effect, Schema } from "effect"
import { HttpClient } from "effect/http"
import { define } from "@opencode/plugin/effect/plugin"
import { WebSearchMcp } from "./mcp.js"

export const endpoint = "https://mcp.exa.ai/mcp"

const McpInput = Schema.Struct({
  query: Schema.String,
  numResults: Schema.Number.pipe(Schema.optional),
})

export const Plugin = define({
  id: "skycode.websearch.exa",
  effect: Effect.fn(function* (ctx) {
    const http = yield* HttpClient.HttpClient
    yield* ctx.websearch.transform((editor) => {
      editor.add({
        id: "exa",
        name: "Exa",
        execute: (input) =>
          Effect.gen(function* () {
            const result = yield* WebSearchMcp.call(
              http,
              endpoint,
              "web_search_exa",
              { input: McpInput, output: WebSearchMcp.TextOutput },
              { query: input.query, numResults: 8 },
            )
            const content = result?.content.find((item) => item.text)
            return content ? parseResults(content.text) : []
          }),
      })
    })
  }),
})

function parseResults(text: string) {
  return text.split(/\n\n---\n\n/).flatMap((block) => {
    const url = block.match(/^URL:\s*(.+)$/m)?.[1]?.trim()
    if (!url) return []
    const title = block.match(/^Title:\s*(.+)$/m)?.[1]?.trim()
    const publishedText = block.match(/^Published:\s*(.+)$/m)?.[1]?.trim()
    const published = publishedText && publishedText !== "N/A" ? Date.parse(publishedText) : undefined
    const content = block.match(/^(?:Highlights|Text):\s*\n?([\s\S]*)$/m)?.[1]?.trim()
    return [
      {
        url,
        ...(title && title !== "N/A" ? { title } : {}),
        ...(content ? { content } : {}),
        time: { ...(published !== undefined && Number.isFinite(published) ? { published } : {}) },
      },
    ]
  })
}
