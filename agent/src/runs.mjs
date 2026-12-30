import { HttpError } from "./http.mjs";

const FLUSH_INTERVAL_MS = 500;

function buildHistory(conversation, messages) {
  const history = [];
  if (conversation.systemPrompt.trim()) {
    history.push({ role: "system", content: conversation.systemPrompt });
  }
  for (const message of messages) {
    if (message.status === "streaming") continue;
    if (message.role === "assistant" && !message.content) continue;
    history.push({ role: message.role, content: message.content });
  }
  return history;
}

function describe(error) {
  return error instanceof Error && error.message ? error.message : "不明なエラーが発生しました。";
}

export function createRunManager({ store, ollama, log }) {
  const runs = new Map();

  function emit(run, event, data) {
    for (const listener of [...run.listeners]) {
      try {
        listener.send(event, data);
      } catch {
        run.listeners.delete(listener);
      }
    }
  }

  async function execute(conversationId, run, model, history) {
    const startedAt = Date.now();
    let lastFlush = 0;
    let evalCount = 0;
    let evalDuration = 0;
    let status = "done";
    let errorMessage = null;

    const flush = () => {
      const now = Date.now();
      if (now - lastFlush < FLUSH_INTERVAL_MS) return;
      lastFlush = now;
      store.updateMessage(run.assistantId, {
        content: run.content,
        thinking: run.thinking || null,
      });
    };

    try {
      for await (const chunk of ollama.chat({
        model,
        messages: history,
        signal: run.controller.signal,
      })) {
        const delta = {};
        const content = chunk.message?.content;
        const thinking = chunk.message?.thinking;
        if (thinking) {
          run.thinking += thinking;
          delta.thinking = thinking;
        }
        if (content) {
          run.content += content;
          delta.content = content;
        }
        if (delta.content || delta.thinking) {
          emit(run, "delta", delta);
          flush();
        }
        if (chunk.done) {
          evalCount = chunk.eval_count ?? 0;
          evalDuration = chunk.eval_duration ?? 0;
        }
      }
    } catch (error) {
      if (run.stopRequested) {
        status = "stopped";
      } else {
        status = "error";
        errorMessage = describe(error);
        log(`生成に失敗しました: ${errorMessage}`);
      }
    }

    const stats =
      evalCount > 0 && evalDuration > 0
        ? {
            evalCount,
            tokensPerSecond: evalCount / (evalDuration / 1e9),
            totalMs: Date.now() - startedAt,
          }
        : null;

    const message = store.updateMessage(run.assistantId, {
      content: run.content,
      thinking: run.thinking || null,
      status,
      errorMessage,
      stats: stats ? JSON.stringify(stats) : null,
    });
    store.touchConversation(conversationId);
    runs.delete(conversationId);

    emit(run, "done", { message });
    for (const listener of run.listeners) {
      try {
        listener.close();
      } catch {
        // すでに切断されている接続は無視する
      }
    }
    run.listeners.clear();
  }

  return {
    isRunning: (conversationId) => runs.has(conversationId),

    start(conversationId) {
      const conversation = store.getConversation(conversationId);
      if (!conversation) throw new HttpError(404, "not_found", "チャットが見つかりません。");
      if (runs.has(conversationId)) {
        throw new HttpError(409, "already_generating", "このチャットは応答を生成中です。");
      }
      if (!conversation.model) {
        throw new HttpError(400, "model_required", "モデルを選択してください。");
      }

      const history = buildHistory(conversation, store.listMessages(conversationId));
      const assistant = store.addMessage({
        conversationId,
        role: "assistant",
        content: "",
        status: "streaming",
        model: conversation.model,
      });

      const run = {
        assistantId: assistant.id,
        content: "",
        thinking: "",
        listeners: new Set(),
        controller: new AbortController(),
        stopRequested: false,
        finished: undefined,
      };
      runs.set(conversationId, run);
      run.finished = execute(conversationId, run, conversation.model, history).catch((error) => {
        log(`生成の後始末に失敗しました: ${describe(error)}`);
        runs.delete(conversationId);
      });
      return assistant;
    },

    subscribe(conversationId, listener) {
      const run = runs.get(conversationId);
      if (!run) return undefined;
      listener.send("snapshot", {
        messageId: run.assistantId,
        content: run.content,
        thinking: run.thinking,
      });
      run.listeners.add(listener);
      return () => run.listeners.delete(listener);
    },

    stop(conversationId) {
      const run = runs.get(conversationId);
      if (!run) return false;
      run.stopRequested = true;
      run.controller.abort();
      return true;
    },

    async shutdown() {
      const pending = [];
      for (const run of runs.values()) {
        run.stopRequested = true;
        run.controller.abort();
        pending.push(run.finished);
      }
      await Promise.race([
        Promise.allSettled(pending),
        new Promise((resolve) => setTimeout(resolve, 3_000)),
      ]);
    },
  };
}
