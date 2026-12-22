<div align="center">

<img src="resources/icon.png" alt="Kona" width="92" />

# Kona

**Diseñado para una gran experiencia multi-agente.**

<p>
  <a href="https://github.com/konnga/kona/releases/latest"><img src="https://img.shields.io/github/v/release/konnga/kona?logo=github&amp;label=release&amp;color=1f6feb" alt="Última versión" /></a>
  <a href="https://github.com/konnga/kona/releases"><img src="https://img.shields.io/github/downloads/konnga/kona/total?logo=github&amp;label=release%20downloads&amp;color=2ea043" alt="Descargas de lanzamientos" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/konnga/kona?color=d29922" alt="Licencia" /></a>
  <a href="https://konnga.github.io/kona/en/"><img src="https://img.shields.io/badge/website-English-1f6feb" alt="Sitio web" /></a>
</p>

<p>
  <a href="README.md">English</a> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="README.ja.md">日本語</a> ·
  <a href="README.ko.md">한국어</a> ·
  <b>Español</b>
</p>

<p>
  <a href="https://github.com/konnga/kona/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/download-macos-dark.svg" /><source media="(prefers-color-scheme: light)" srcset="docs/assets/download-macos-light.svg" /><img src="docs/assets/download-macos-light.svg" alt="Descargar para macOS" height="38" /></picture></a>&nbsp;&nbsp;<a href="https://github.com/konnga/kona/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/download-windows-dark.svg" /><source media="(prefers-color-scheme: light)" srcset="docs/assets/download-windows-light.svg" /><img src="docs/assets/download-windows-light.svg" alt="Descargar para Windows" height="38" /></picture></a>&nbsp;&nbsp;<a href="https://github.com/konnga/kona/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/download-linux-dark.svg" /><source media="(prefers-color-scheme: light)" srcset="docs/assets/download-linux-light.svg" /><img src="docs/assets/download-linux-light.svg" alt="Descargar para Linux" height="38" /></picture></a>
</p>

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/kona-flow-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/kona-flow-light.svg" />
  <img src="docs/assets/kona-flow-light.svg" alt="Diagrama de flujo multi-agente de Kona" width="100%" />
</picture>

</div>

---

## Características

<table>
<tr>
<td width="34%" valign="middle">

### Sesiones paralelas en paneles divididos

Abre hasta 3 conversaciones de agentes en paralelo con divisores ajustables para implementar, revisar y comparar resultados sin cambiar de pestaña.

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/split-panes-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/split-panes-light.webp" />
  <img src="docs/assets/shots/split-panes-light.webp" alt="Sesiones paralelas en paneles divididos en Kona" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### Colaboración multi-agente y ahorro de tokens

Combina planificadores avanzados con ejecutores económicos en worktrees y revisores de solo lectura. El enrutamiento por niveles, el contexto compacto y la entrega por lotes reducen el consumo de tokens con fusión en un clic.

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/collaboration-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/collaboration-light.webp" />
  <img src="docs/assets/shots/collaboration-light.webp" alt="Colaboración multi-agente y ahorro de tokens en Kona" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### Espacio de trabajo de tres columnas

Ejecuta más de 20 agentes locales en una sola ventana con cambio de modelo, menciones `@` y un daemon independiente que sigue activo al cerrar la ventana.

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/workbench-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/workbench-light.webp" />
  <img src="docs/assets/shots/workbench-light.webp" alt="Espacio de trabajo de tres columnas de Kona" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### Revisión de diffs y Git integrado

Haz clic en cualquier línea o rango del diff para comentar y enviarlo directo al agente, con staging por línea, conflictos a tres vías y PRs de GitHub.

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/diff-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/diff-light.webp" />
  <img src="docs/assets/shots/diff-light.webp" alt="Revisión de diff en línea con anotaciones en Kona" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### Resumen unificado y Worktrees

Resuelve cada aprobación con un clic (**Allow / Reject / Stop**) y ejecuta subtareas paralelas en Git worktrees aislados con plantillas y colas.

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/overview-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/overview-light.webp" />
  <img src="docs/assets/shots/overview-light.webp" alt="Resumen de trabajo de Kona con aprobaciones y worktrees paralelos" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### Editor, PTY real y vista previa

Edita código con búsqueda global `⌘⇧F`, acopla una terminal `node-pty` persistente bajo el chat y previsualiza `localhost` en un navegador aislado.

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/terminal-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/terminal-light.webp" />
  <img src="docs/assets/shots/terminal-light.webp" alt="Terminal PTY real integrada en Kona" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### Enrutamiento limpio y Skills / MCP

Inyecta proveedores personalizados o importaciones `cc-switch` por proceso sin alterar configuraciones globales y sincroniza Skills y MCP entre agentes.

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/providers-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/providers-light.webp" />
  <img src="docs/assets/shots/providers-light.webp" alt="Enrutamiento visual de proveedores de modelos en Kona" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### Analítica unificada de uso y gasto

Agrega los registros locales de todos tus agentes en un panel con mapa de calor anual, tendencias diarias, tasa de caché y coste estimado.

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/usage-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/usage-light.webp" />
  <img src="docs/assets/shots/usage-light.webp" alt="Panel de uso de tokens y gasto estimado en Kona" width="100%" />
</picture>
</td>
</tr>
</table>

---

## Agentes compatibles

Kona ejecuta directamente las CLI y runtimes reales ya instalados en tu equipo, reutilizando tus cuentas nativas, catálogos de modelos y sesiones existentes sin formatos propietarios.

### Integraciones nativas y de runtime dedicadas

| Agente | Protocolo | Historial nativo / Reanudar | Proveedores personalizados | Notas |
| --- | --- | :---: | :---: | --- |
| **Claude Code** | `stream-json` | ✓ | ✓ | Catálogo nativo, aprobaciones, reanudación y enrutamiento aislado |
| **Codex CLI** | `app-server` | ✓ | ✓ | Ejecución real, aprobaciones, permisos, reanudación nativa y traspaso |
| **Pi 1.7+** | `rpc` | ✓ | ✓ | Runtime real con extensión de aprobación de escritura y proveedores |
| **DeepSeek Harness (DSH)** | `acp` | ✓ | ✓ | Runtime ACP, historial nativo y enrutamiento personalizado |
| **Antigravity** | `acp` | ✓ | — | Ejecución ACP real, historial nativo y traspaso entre agentes |
| **WorkBuddy / WorkBuddy AI** | `acp` | ✓ | ✓ | Perfiles multicuenta independientes e historial nativo |
| **ZCode** | `app-server` | ✓ | — | Driver de runtime real e historial de sesiones nativas |

### Ecosistema ACP (Agent Client Protocol)

Kona también detecta y ejecuta automáticamente 18 agentes locales compatibles con ACP:

<p>
  <kbd>Cursor</kbd>&nbsp;
  <kbd>OpenCode</kbd>&nbsp;
  <kbd>Gemini CLI</kbd>&nbsp;
  <kbd>Kimi Code</kbd>&nbsp;
  <kbd>Qwen Code</kbd>&nbsp;
  <kbd>CodeBuddy</kbd>&nbsp;
  <kbd>TRAE</kbd>&nbsp;
  <kbd>Qoder</kbd>&nbsp;
  <kbd>Qoder CN</kbd>&nbsp;
  <kbd>Kiro</kbd>&nbsp;
  <kbd>GitHub Copilot</kbd>&nbsp;
  <kbd>MiniMax Code</kbd>&nbsp;
  <kbd>Goose</kbd>&nbsp;
  <kbd>Kilo CLI</kbd>&nbsp;
  <kbd>Cline</kbd>&nbsp;
  <kbd>Oh My Pi</kbd>&nbsp;
  <kbd>Hermes</kbd>&nbsp;
  <kbd>Auggie</kbd>
</p>

> **En desarrollo**: Doubao (configuración de plataforma abierta lista) y la integración de espacio personal de ChatGPT se documentan en [Readiness & Verification](docs/readiness.md) y [Agent Setup](docs/agent-setup.md).

---

## Instalación

### Descarga desde GitHub Releases

Los instaladores de escritorio para **macOS**, **Windows** y **Linux** se distribuyen a través de **[GitHub Releases](https://github.com/konnga/kona/releases/latest)**:

| Plataforma | Arquitectura | Paquete |
| --- | --- | --- |
| **macOS** | Apple Silicon (`arm64`) / Intel (`x64`) | `.dmg` / `.zip` |
| **Windows** | `x64` / `arm64` | `.exe` (Instalador) / `.zip` |
| **Linux** | `x64` / `arm64` | `.AppImage` / `.deb` |

1. Descarga el paquete más reciente para tu sistema en [GitHub Releases](https://github.com/konnga/kona/releases/latest).
2. Asegúrate de tener instalado e iniciado sesión en al menos una CLI compatible (`claude`, `codex`, `pi` o cualquier CLI ACP), o configura un proveedor en **Settings → Model provider**.
3. Abre **Kona**; detectará automáticamente los agentes disponibles en tu equipo.

<details>
<summary><b>Compilar y ejecutar desde el código fuente</b></summary>

Requiere **Node.js >= 22.13** y **pnpm**.

```sh
pnpm install

# Iniciar la aplicación en modo desarrollo (usa KONA_HOME para aislar los datos)
pnpm dev
```

Comandos útiles de verificación y empaquetado:

```sh
pnpm test            # Pruebas unitarias sin conexión (no consumen cuota de modelos)
pnpm check           # Verificación de enlaces, tipos, pruebas y compilación completa
pnpm package         # Generar instaladores de escritorio para la plataforma actual
pnpm verify --list   # Listar scripts de verificación por módulo
```

</details>

---

## Colaboradores

Gracias a todas las personas que ayudan a diseñar, construir y mejorar Kona.

[![Colaboradores de Kona](https://contrib.rocks/image?repo=konnga/kona&max=100)](https://github.com/konnga/kona/graphs/contributors)

---

## Siguientes lecturas

- [Agent Setup](docs/agent-setup.md) — Detección de CLI locales, instalador integrado, multicuenta y proveedores sin drift
- [Skills & MCP](docs/agent-capabilities.md) — Gestión, sincronización y descubrimiento de Skills y servidores MCP
- [Workspace](docs/workspace.md) — Paneles divididos, sesiones nativas, editor de código, terminal PTY y navegador integrado
- [Git Workspace](docs/git-workspace.md) — Staging por bloque/línea, revisión de diffs en línea, conflictos 3-way, historial y PRs
- [Work Overview](docs/work-overview.md) — Vista general multi-agente, subtareas en worktrees, colas DAG y roles
- [Usage Dashboard](docs/usage-dashboard.md) — Analítica de tokens de 42 fuentes, precios personalizados y cuotas en la barra de estado
- [Settings](docs/settings.md) — Temas visuales, preferencias y atajos de teclado
- [Readiness](docs/readiness.md) — Matriz de integración de agentes, límites conocidos y comandos de verificación
- [Architecture Notes](.agents/notes/README.md) — Decisiones de ingeniería y compromisos de diseño

---

## Licencia

Kona se distribuye bajo la licencia **[GNU Affero General Public License v3.0](LICENSE)** (`AGPL-3.0-only`). Si distribuyes versiones modificadas u ofreces el software como servicio en red, debes proporcionar el código fuente correspondiente bajo la misma licencia.

Los datos de terceros y el código adaptado incluidos conservan sus respectivas licencias; consulta [`resources/licenses/`](resources/licenses) y [usage-adapters NOTICE](src/service/usage-adapters/NOTICE.md).
