export type MessageRole = "user" | "assistant";
export type MessageStatus = "streaming" | "done" | "stopped" | "error";

export interface Conversation {
  id: string;
  title: string;
  model: string;
  systemPrompt: string;
  createdAt: number;
  updatedAt: number;
}

export interface MessageStats {
  evalCount: number;
  tokensPerSecond: number;
  totalMs: number;
}

export interface Message {
  id: string;
  conversationId: string;
  role: MessageRole;
  content: string;
  thinking?: string;
  model?: string;
  status?: MessageStatus;
  errorMessage?: string;
  stats?: MessageStats;
  createdAt: number;
}

export interface ConversationDetail {
  conversation: Conversation;
  messages: Message[];
  generating: boolean;
}

export interface ModelInfoDetails {
  family?: string;
  parameter_size?: string;
  quantization_level?: string;
  format?: string;
}

export interface OllamaModel {
  name: string;
  size: number;
  digest: string;
  modified_at: string;
  details?: ModelInfoDetails;
}

export interface RunningModel {
  name: string;
  size?: number;
  expires_at?: string;
}

export interface ModelDetails {
  details?: ModelInfoDetails;
  capabilities?: string[];
}

export interface PullProgress {
  status: string;
  digest?: string;
  total?: number;
  completed?: number;
}

export interface AgentStatus {
  agent: { version: string; hostname: string; platform: string };
  ollama: { reachable: boolean; version?: string; error?: string };
  device: { id: string; name: string };
}

export interface DeviceInfo {
  id: string;
  name: string;
  userAgent?: string;
  createdAt: number;
  lastSeenAt: number;
}
