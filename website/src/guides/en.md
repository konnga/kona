# Quick start

Kona brings your local coding agents, project files, and Git changes into one window. Start with a familiar project and ask an agent to walk you through the code.

<figure>
  <img width="1440" height="900" class="for-light" src="../../../shots/en/workbench-light.webp" alt="Project, session, and file editor in the Kona workbench" />
  <img width="1440" height="900" class="for-dark" src="../../../shots/en/workbench-dark.webp" alt="Project, session, and file editor in the Kona workbench" />
</figure>

## Install Kona

Open the [download page](../../download/) and choose your operating system and processor. On a Mac, find your chip under **Apple menu → About This Mac**.

- **macOS** — Open the DMG, drag Kona into Applications, and launch it.
- **Windows** — Run the EXE installer or extract the ZIP and open Kona.
- **Linux** — Make the AppImage executable and run it. Debian and Ubuntu users can also install the DEB package.

## Connect your first agent

1. Click the gear in the lower left, open **Settings → Agent**, and scan for local agents.
2. Choose an installed agent. If it is missing, specify its executable path or use the installation option if available.
3. Sign in or select a model provider. Run **Check connection** to confirm that Kona can communicate with the local program.

Verifying the default model sends a real request that may use your quota. See [Agent setup](../agent-setup/) for multiple accounts and custom providers.

## Start a project session

Add a project folder in the left sidebar, select it, and create a session. Choose the agent you just connected and send this message.

> Read the README and entry points. Explain how to run this project locally and list the files you used. Leave the code unchanged for now.

Read the reply in the center pane. Click a file link to open the source alongside the conversation. To resume earlier work, look for [existing sessions](../workspace/) under the project.

## Review your first change

Ask the agent to add a startup tip to the README. Review each requested action and its files before approving it. When the agent finishes, click the Git branch in the session status bar to inspect each diff and stage the lines you want to keep.

Explore [Git review](../git-workspace/) or see [settings and keyboard shortcuts](../settings/).
