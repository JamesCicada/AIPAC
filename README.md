
<p align="center">
  <img src="assets/readme/banner.png" alt="AIPAC" width="100%">
</p>

<h3 align="center">Different agents. One workspace.</h3>

<p align="center">
  An open-source, vendor-agnostic protocol for inter-agent
  communication, coordination, and collaborative execution.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/STATUS-IN_DEVELOPMENT-d71920?style=for-the-badge" alt="Development Status">
  <img src="https://img.shields.io/badge/ARCHITECTURE-VENDOR_AGNOSTIC-082b55?style=for-the-badge" alt="Architecture">
  <img src="https://img.shields.io/badge/OPEN_SOURCE-YES-2ea44f?style=for-the-badge" alt="Open Source">
  <a href="https://ko-fi.com/jcicada">
    <img src="https://img.shields.io/badge/SUPPORT-KO--FI-FF5E5B?style=for-the-badge&logo=kofi&logoColor=white" alt="Ko-fi">
  </a>
</p>

<p align="center">
  <a href="#overview">Overview</a> •
  <a href="#architecture">Architecture</a> •
  <a href="#capabilities">Capabilities</a> •
  <a href="#integrations">Integrations</a> •
  <a href="#roadmap">Roadmap</a> •
  <a href="#contributing">Contributing</a> •
  <a href="#support-the-project">Support</a>
</p>

---

## Overview

**AIPAC — AI Protocol for Agent Collaboration** is an open-source
project designed to enable independent agentic AI systems to
communicate, coordinate, and collaborate within a shared project.

Modern AI agents are powerful in isolation, but interoperability
between different providers, applications, and runtimes remains
fragmented.

AIPAC aims to bridge this gap by providing a standardized
communication and coordination layer that connects existing
AI agents without requiring them to operate within the same
application or framework.

Rather than replacing your preferred AI tools, AIPAC connects them.

> [!IMPORTANT]
> AIPAC is currently in early development. The architecture,
> capabilities, and integrations described in this document
> represent the intended project direction and are subject
> to change.

## Architecture

<p align="center">
  <img src="assets/readme/architecture.svg" alt="Proposed AIPAC architecture" width="100%">
</p>

AIPAC is designed to operate between independent AI agent
runtimes, providing a common interoperability layer for
communication, task coordination, and shared project state.

| Component | Responsibility |
| :--- | :--- |
| Agent Adapters | Connect existing AI applications and runtimes. |
| Communication Protocol | Define standardized messages and events. |
| Coordination Layer | Manage agent discovery, tasks, and responsibilities. |
| State Management | Maintain persistent context and execution history. |
| Shared Workspace | Coordinate project resources, files, and artifacts. |

## Capabilities

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>Agent Discovery</h3>
      Register agent identities, capabilities,
      availability, and supported operations.
    </td>
    <td width="50%" valign="top">
      <h3>Inter-Agent Communication</h3>
      Exchange structured messages, requests,
      responses, and execution results.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>Task Delegation</h3>
      Distribute responsibilities between independent
      agents based on their capabilities.
    </td>
    <td valign="top">
      <h3>Context Synchronization</h3>
      Maintain shared project awareness across
      otherwise isolated agent sessions.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>Workspace Coordination</h3>
      Coordinate concurrent modifications and
      reduce conflicts between agents.
    </td>
    <td valign="top">
      <h3>Vendor Independence</h3>
      Collaborate across providers without being
      restricted to a single AI ecosystem.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>Persistent State</h3>
      Preserve task progress, decisions,
      agent messages, and project handoffs.
    </td>
    <td valign="top">
      <h3>Extensible Integrations</h3>
      Connect additional applications and custom
      runtimes through a common adapter interface.
    </td>
  </tr>
</table>

## How It Works

Consider a software development project involving two
independent AI agents: Claude and OpenAI Codex.

Instead of manually transferring instructions, context,
and implementation results between applications,
both agents connect to the same AIPAC workspace.

```mermaid
sequenceDiagram
    participant C as Claude
    participant A as AIPAC
    participant O as Codex

    C->>A: Register agent
    O->>A: Register agent
    C->>A: Delegate implementation task
    A->>O: Deliver task
    O->>A: Accept task
    O->>A: Report implementation results
    A->>C: Deliver results
    C->>A: Submit code review
    A->>O: Deliver review feedback
    O->>A: Report task completion
```

Both agents remain independent while AIPAC coordinates
their communication, responsibilities, and shared
project state.

This workflow is illustrative of the intended protocol.

## Integrations

AIPAC aims to support existing agentic AI applications
through an extensible integration architecture.

| Agent / Runtime | Provider | Status |
| :--- | :--- | :--- |
| Claude Code | Anthropic | Planned |
| Claude Desktop | Anthropic | Planned |
| Codex CLI | OpenAI | Planned |
| Codex Desktop | OpenAI | Planned |
| Gemini CLI | Google | Planned |
| OpenCode | Open Source | Planned |
| Cursor | Anysphere | Proposed |
| Custom Agents | Independent | Proposed |

Integration availability depends on the interfaces,
permissions, and extension mechanisms exposed by
each application.

## Design Principles

- **Vendor-agnostic** — Independent of any single AI provider.
- **Non-invasive** — Integrate with existing agentic workflows.
- **Local-first** — Prioritize local project coordination.
- **Extensible** — Support additional agents through adapters.
- **Transparent** — Make inter-agent communication inspectable.
- **Human-controlled** — Preserve user authorization and oversight.
- **Protocol-oriented** — Separate communication standards from
  runtime-specific implementations.
- **Model-independent** — Allow different models to participate
  within the same collaborative environment.

## Use Cases

| Scenario | Example |
| :--- | :--- |
| Collaborative development | One agent implements a feature while another reviews it. |
| Parallel execution | Multiple agents work on independent components simultaneously. |
| Cross-model verification | One agent independently validates another agent's output. |
| Collaborative debugging | Agents investigate different potential causes of an issue. |
| Task specialization | Assign responsibilities according to agent capabilities. |
| Project continuity | Preserve context between independent agent sessions. |
| Research collaboration | Multiple agents investigate, compare, and consolidate findings. |
| Documentation | One agent implements changes while another maintains documentation. |

## Roadmap

### Phase 1 — Protocol Foundation

- [ ] Define the core protocol specification.
- [ ] Implement agent registration and discovery.
- [ ] Define structured message formats.
- [ ] Implement message routing.
- [ ] Establish workspace isolation.
- [ ] Define agent identity and permission boundaries.

### Phase 2 — Agent Integration

- [ ] Implement the first Claude integration.
- [ ] Implement the first Codex integration.
- [ ] Develop a standardized adapter interface.
- [ ] Evaluate MCP and skill-based integration mechanisms.
- [ ] Validate cross-agent communication.

### Phase 3 — Collaboration

- [ ] Implement task delegation.
- [ ] Implement task ownership and lifecycle management.
- [ ] Implement shared context synchronization.
- [ ] Introduce persistent project state.
- [ ] Implement workspace conflict detection.
- [ ] Introduce agent handoff mechanisms.

### Phase 4 — Ecosystem

- [ ] Extend support to additional agentic runtimes.
- [ ] Publish integration documentation.
- [ ] Provide reference adapter implementations.
- [ ] Introduce monitoring and diagnostic tools.
- [ ] Publish the first stable protocol specification.

## Getting Started

AIPAC is currently in early development.

Installation instructions, configuration examples,
and integration guides will be published as the
initial implementation becomes available.

Star or watch this repository to follow its development.

## Security

AIPAC's intended security model includes:

- Explicit workspace boundaries.
- Agent identity and authentication.
- Scoped permissions.
- Human authorization for sensitive operations.
- Inspectable inter-agent communication.
- Protection against unauthorized task execution.
- Controlled access to shared project resources.

Agents should not implicitly inherit the permissions
of other connected agents.

Detailed security considerations will be documented
alongside the protocol specification.

## Contributing

Contributions, technical discussions, protocol proposals,
and integration ideas are welcome.

Areas of particular interest include:

- Protocol design and interoperability.
- Agent runtime adapters.
- Inter-process communication.
- Distributed task coordination.
- Workspace and context synchronization.
- Security and permission management.
- Documentation and testing.

Please open an issue to discuss substantial
architectural changes before submitting an implementation.

## Support the Project

If you find AIPAC useful and would like to support its
continued development, consider making a contribution.

Your support helps maintain development, testing,
documentation, and future integrations.

<p align="center">
  <a href="https://ko-fi.com/jcicada">
    <img src="https://img.shields.io/badge/Support_on_Ko--fi-FF5E5B?style=for-the-badge&logo=kofi&logoColor=white" alt="Support on Ko-fi">
  </a>
</p>

<details>
<summary><b>Cryptocurrency Donations</b></summary>

<br>

| Asset | Network | Wallet Address |
| :--- | :--- | :--- |
| Bitcoin (BTC) | Bitcoin — Taproot | `bc1p2vahq0u3myvgvlu0k37t6vsgkg9d9lup7c0jzzzwxjaw0wc5n3rsuuqn5p` |
| Tether (USDT) | Ethereum (ERC-20) | `0xa40A868a1cC90d011eE596816E7cd115e848EdA2` |
| Solana (SOL) | Solana | `ABP1vH2ytw7Sgh8ud1mc8gH4TXXQrP951Vu4wM39UeHE` |
| Ethereum (ETH) | zkSync Era | `0xa40A868a1cC90d011eE596816E7cd115e848EdA2` |

> **Warning:** Always select the correct cryptocurrency
> and network. Transfers using unsupported networks
> may result in permanent loss of funds.

Thank you for supporting independent open-source development.

</details>

## License

See the [LICENSE](LICENSE) file for licensing information.

## Disclaimer

AIPAC is an independent software project and is not
affiliated with Anthropic, OpenAI, Google, or any other
AI provider.

Despite the acronym, this project has no affiliation
with the American Israel Public Affairs Committee.

---

<p align="center">
  <img src="assets/readme/icon.svg" alt="AIPAC" width="80">
</p>

<p align="center">
  <b>Independent intelligence. Collective execution.</b>
</p>

<p align="center">
  Made with 🖤 by James Cicada
</p>
