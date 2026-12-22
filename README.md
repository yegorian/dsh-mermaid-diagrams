# Mermaid Diagrams for DeepSeek Harness

Render Mermaid code blocks as interactive, theme-aware diagrams directly in
[DeepSeek Harness](https://github.com/deepseek-ai/DeepSeek-Harness) chat.

## Features

- **Diagram and code views** — switch between the rendered diagram and its
  source. The copy button copies the source in either view.
- **Pan and zoom** — drag to pan, use the zoom buttons or fit the diagram to
  the available space. Trackpad pinch and `Ctrl` + mouse wheel also zoom.
- **Theme aware** — diagrams follow the active DSH theme and its custom colors.
- **Streaming friendly** — unfinished blocks stay as code while the response
  streams, then render when it finishes unless you selected code view.
- **Clear errors** — invalid diagrams show their source and an error message;
  select **Diagram** to retry.
- **Local rendering** — Mermaid 11.17.2 is included in the client bundle, so
  the library does not need to be downloaded at runtime.

## Requirements

DeepSeek Harness with client plugin support and the
`conversation.chat.markdown.fence` slot. Tested with DSH `0.3.0-rc.4`.

## Installation

1. Download or clone this repository. If downloading an archive, extract it.
2. Open **Plugins** in DSH and add the extracted or cloned folder as a local
   plugin.
3. Enable **Mermaid diagrams** in the profile you use.
4. Open a chat containing a fenced `mermaid` block. If a diagram does not
   appear in an existing chat, scroll to the block or refresh the DSH window.

The repository includes the prebuilt `client.js`; no build is required to
install the plugin locally.

## Controls

| Action | Control |
| --- | --- |
| Switch view | **Diagram** / **Code** |
| Pan | Drag with a mouse or finger; use arrow keys when the diagram is focused |
| Pan faster | `Shift` + arrow keys |
| Zoom | `+` / `−` buttons, trackpad pinch, or `Ctrl` + mouse wheel |
| Keyboard zoom | `+` / `−` when the diagram is focused |
| Reset zoom | Select the zoom percentage |
| Fit diagram | **Fit** button or `0` when the diagram is focused |

The normal mouse wheel continues to scroll the chat. The interface supports
English and Russian, with English as the fallback.

## Limitations

- Only fenced blocks labeled `mermaid` are rendered; other code blocks are
  unchanged. Code view is plain text without syntax highlighting.
- The bundled Mermaid version determines supported diagram types. Diagrams
  referencing external resources, icons, or plugins require those resources
  to be available to the browser.
- Diagram source is rendered locally and is not sent to an external service by
  the plugin. External resources referenced by a diagram may require network
  access.

## Development

The interface and palette sources are in `src/`. Install dependencies and
rebuild the committed client bundle after changing them:

```sh
npm ci
npm run build
npm run check
```

The check script validates package metadata, exports, the icon, and the client
bundle. It does not replace testing the plugin in DSH.

## License

The plugin is distributed under the [MIT License](LICENSE). For Mermaid and
other bundled dependencies, see [third-party notices](THIRD_PARTY_NOTICES.md)
and the license comments in `client.js`.
