import type { KnownApp } from './types.js';

// The detection table. Adding an app is a one-line PR: add one row here.
// Bundle IDs verified against Homebrew cask files and vendor installers.
export const KNOWN_APPS: KnownApp[] = [
  { name: 'Claude', bundleId: 'com.anthropic.claudefordesktop', tag: 'AI app' },
  { name: 'Cursor', bundleId: 'com.todesktop.230313mzl4w4u92', tag: 'AI app' },
  { name: 'ChatGPT / Codex', bundleId: 'com.openai.codex', tag: 'AI app' },
  { name: 'ChatGPT Classic', bundleId: 'com.openai.chat', tag: 'AI app' },
  { name: 'ChatGPT Atlas', bundleId: 'com.openai.atlas', tag: 'AI app' },
  { name: 'Perplexity', bundleId: 'ai.perplexity.macv3', tag: 'AI app' },
  { name: 'Comet', bundleId: 'ai.perplexity.comet', tag: 'AI app' },
  { name: 'Gemini', bundleId: 'com.google.GeminiMacOS', tag: 'AI app' },
  { name: 'Google Antigravity', bundleId: 'com.google.antigravity', tag: 'AI app' },
  { name: 'Google Antigravity IDE', bundleId: 'com.google.antigravity-ide', tag: 'AI app' },
  { name: 'Raycast', bundleId: 'com.raycast.macos', tag: 'General app with AI features' },
  { name: 'Granola', bundleId: 'com.granola.app', tag: 'AI app' },
  { name: 'Superwhisper', bundleId: 'com.superduper.superwhisper', tag: 'AI app' },
  { name: 'Windsurf', bundleId: 'com.exafunction.windsurf', tag: 'AI app' },
  { name: 'Microsoft Copilot', bundleId: 'com.microsoft.m365copilot', tag: 'AI app' },
  { name: 'GitHub Copilot', bundleId: 'com.github.githubapp', tag: 'AI app' },
  { name: 'GitHub Copilot for Xcode', bundleId: 'com.github.CopilotForXcode', tag: 'AI app' },
  { name: 'Ollama', bundleId: 'com.electron.ollama', tag: 'AI app' },
  { name: 'LM Studio', bundleId: 'ai.elementlabs.lmstudio', tag: 'AI app' },
  { name: 'Jan', bundleId: 'jan.ai.app', tag: 'AI app' },
  { name: 'MacWhisper', bundleId: 'com.goodsnooze.MacWhisper', tag: 'AI app' },
  { name: 'Wispr Flow', bundleId: 'com.electron.wispr-flow', tag: 'AI app' },
  { name: 'AnythingLLM', bundleId: 'com.anythingllm', tag: 'AI app' },
  { name: 'Kiro', bundleId: 'dev.kiro.desktop', tag: 'AI app' },
  { name: 'OpenCode', bundleId: 'ai.opencode.desktop', tag: 'AI app' },
  { name: 'Notion', bundleId: 'notion.id', tag: 'General app with AI features' },
  { name: 'Warp', bundleId: 'dev.warp.Warp-Stable', tag: 'General app with AI features' },
  { name: 'Zed', bundleId: 'dev.zed.Zed', tag: 'General app with AI features' },
];

export function lookupKnownApp(bundleId: string): KnownApp | undefined {
  return KNOWN_APPS.find((a) => a.bundleId === bundleId);
}
