# 7702Guard — Multi-Chain EIP-7702 Delegation & Security Radar

A 100% client-side, zero-API-key Web3 security scanner that inspects any EVM address across **Ethereum, Arbitrum, Base, BNB Chain, Polygon, and Optimism** in one click.

## Live Demo
- Cloudflare Workers: https://guard7702.chat-my4zuk02.workers.dev
- GitHub Pages: https://umut0301.github.io/7702guard/

## Features
- **Real-time EIP-7702 Detection**: Parses `0xef0100` delegation indicator bytecode across 6 major EVM chains simultaneously.
- **Delegator Identification**: Recognizes known wallet implementations (MetaMask, Ambire, Alchemy, Safe, Trust Wallet, OKX, etc.) and flags unknown delegate contracts with direct explorer links.
- **Revocation Guide**: Step-by-step safety checklist to reset unwanted EIP-7702 delegations back to `0x0000000000000000000000000000000000000000`.
- **Pro Batch Audit**: Scan up to 50 EVM addresses in one batch and export full CSV / JSON security audit reports, unlocked via direct on-chain payment (no login, no backend).
- **Privacy First**: Read-only public RPC calls directly from your browser. Never asks for seed phrases or private keys.

## License
MIT
