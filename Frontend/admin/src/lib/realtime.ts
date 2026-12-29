import { useEffect, useRef } from 'react';
import type { RealtimeSignal, RealtimeTopic } from '@shared/types';
import { API_BASE_URL, getAdminToken } from '@/services/api-client';

/** `null`: không rõ phần nào vừa đổi, nơi nghe nên tải lại. */
type Listener = (topics: RealtimeTopic[] | null) => void;

const listeners = new Set<Listener>();
const emit: Listener = (topics) => listeners.forEach((listener) => listener(topics));

/** Backend gửi tin giữ kết nối mỗi 25 giây; im lặng quá mốc này thì coi như đã đứt. */
const SILENCE_LIMIT_MS = 60_000;
/** Làm mới định kỳ, bù cho lúc mất kết nối hoặc dữ liệu được ghi qua một backend khác. */
const REFRESH_MS = 60_000;

/**
 * Giữ kết nối GET /notifications/stream và tự nối lại. Dùng fetch thay cho EventSource vì EventSource
 * không gửi được header Authorization (không đưa token lên URL). Trả về hàm ngắt kết nối.
 */
export function startRealtime(): () => void {
  let stopped = false;
  let controller: AbortController | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let refreshedAt = Date.now();

  const refreshAll = () => {
    refreshedAt = Date.now();
    emit(null);
  };

  /** Nghe tới khi kết nối đóng. Trả về true nếu đã nối được. */
  const listen = async (reconnecting: boolean): Promise<boolean> => {
    const current = new AbortController();
    controller = current;
    let silence: ReturnType<typeof setTimeout> | undefined;
    const keepWaiting = () => {
      clearTimeout(silence);
      silence = setTimeout(() => current.abort(), SILENCE_LIMIT_MS);
    };
    let opened = false;
    keepWaiting();
    try {
      const response = await fetch(`${API_BASE_URL}/notifications/stream`, {
        headers: { Authorization: `Bearer ${getAdminToken()}` },
        cache: 'no-store',
        signal: current.signal,
      });
      // Token hết hạn: các API gọi lại sẽ gia hạn phiên, lần nối sau dùng token mới
      if (response.status === 401) refreshAll();
      if (!response.ok || !response.body) return false;

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return opened;
        keepWaiting();
        buffer += decoder.decode(value, { stream: true });
        const messages = buffer.split('\n\n');
        buffer = messages.pop() ?? '';
        for (const message of messages) {
          const data = message.split('\n').find((line) => line.startsWith('data:'));
          if (!data) continue;
          // Đã nối lại xong mới tải bù, để không lọt thay đổi nào ở giữa
          if (!opened && reconnecting) refreshAll();
          opened = true;
          const { topics } = JSON.parse(data.slice(5)) as RealtimeSignal;
          if (topics.length > 0) emit(topics);
        }
      }
    } catch {
      return opened;
    } finally {
      clearTimeout(silence);
    }
  };

  const run = async (reconnecting: boolean, failures: number) => {
    const opened = await listen(reconnecting);
    if (stopped) return;
    const nextFailures = opened ? 0 : failures + 1;
    retryTimer = setTimeout(
      () => run(true, nextFailures),
      Math.min(1000 * 2 ** nextFailures, 30_000),
    );
  };
  run(false, 0);

  const refreshTimer = setInterval(() => {
    if (!document.hidden) refreshAll();
  }, REFRESH_MS);
  const onVisible = () => {
    if (!document.hidden && Date.now() - refreshedAt > 5000) refreshAll();
  };
  document.addEventListener('visibilitychange', onVisible);

  return () => {
    stopped = true;
    controller?.abort();
    clearTimeout(retryTimer);
    clearInterval(refreshTimer);
    document.removeEventListener('visibilitychange', onVisible);
  };
}

/**
 * Gọi `reload` khi một trong các nhóm dữ liệu vừa đổi. `reload` phải tải ngầm: không bật vòng xoay,
 * không đụng form. Khi `paused` (đang mở form dùng dữ liệu này) thì đợi tới lúc hết tạm dừng.
 */
export function useLiveRefresh(
  topics: RealtimeTopic[],
  reload: () => Promise<unknown> | void,
  paused = false,
): void {
  const latest = useRef({ reload, paused });
  latest.current = { reload, paused };
  const running = useRef(false);
  const missed = useRef(false);

  const refresh = useRef(async () => {
    if (latest.current.paused || running.current) {
      missed.current = true;
      return;
    }
    missed.current = false;
    running.current = true;
    try {
      await latest.current.reload();
    } catch {
      // Làm mới ngầm bị lỗi thì giữ dữ liệu đang hiện, lần sau tải lại
    } finally {
      running.current = false;
      if (missed.current && !latest.current.paused) void refresh.current();
    }
  });

  const topicKey = topics.join();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const listener: Listener = (changed) => {
      if (changed && !changed.some((topic) => topicKey.split(',').includes(topic))) return;
      // Một thao tác có thể phát vài tín hiệu liền nhau, gộp thành một lần tải
      clearTimeout(timer);
      timer = setTimeout(() => void refresh.current(), 300);
    };
    listeners.add(listener);
    return () => {
      clearTimeout(timer);
      listeners.delete(listener);
    };
  }, [topicKey]);

  useEffect(() => {
    if (!paused && missed.current) void refresh.current();
  }, [paused]);
}
