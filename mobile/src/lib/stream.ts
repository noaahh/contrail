// Server-sent events for core/api.js watchAircraft: React Native has no EventSource, but expo/fetch
// streams a response. Only what that code uses: open, error and named events, readyState, close,
// and a reconnect after a connection that had opened is lost.
type Event = { data: string };
type Listener = (e: Event) => void;

// Feeds text chunks, gives whole events.
export function eventParser(on: (type: string, data: string) => void, onRetry: (ms: number) => void = () => {}) {
  let rest = '', type = '', data: string[] = [];
  return (chunk: string) => {
    const lines = (rest + chunk).split(/\r\n|\n/);
    rest = lines.pop()!;
    for (const line of lines) {
      if (!line) {
        if (data.length) on(type || 'message', data.join('\n'));
        type = ''; data = [];
      } else if (!line.startsWith(':')) {
        const i = line.indexOf(':'), key = i < 0 ? line : line.slice(0, i), value = i < 0 ? '' : line.slice(i + 1).replace(/^ /, '');
        if (key === 'event') type = value;
        else if (key === 'data') data.push(value);
        else if (key === 'retry' && /^\d+$/.test(value)) onRetry(Number(value));
      }
    }
  };
}

export function eventSource(fetchFn: (url: string, init: any) => Promise<any>) {
  return class Source {
    readyState = 0; // 0 connecting, 1 open, 2 closed
    private on = new Map<string, Listener[]>();
    private abort = new AbortController();
    private retryMs = 3000;
    private timer: ReturnType<typeof setTimeout> | undefined;
    constructor(private url: string) { this.connect(); }

    addEventListener(type: string, fn: Listener) { this.on.set(type, [...(this.on.get(type) ?? []), fn]); }
    close() { this.readyState = 2; clearTimeout(this.timer); this.abort.abort(); }
    private emit(type: string, data = '') { if (this.readyState !== 2 || type === 'error') for (const fn of this.on.get(type) ?? []) fn({ data }); }

    private async connect() {
      let opened = false;
      try {
        const res = await fetchFn(this.url, { headers: { Accept: 'text/event-stream' }, signal: this.abort.signal });
        if (this.closed()) return;
        if (!res.ok || !res.body) throw new Error(`stream: ${res.status}`);
        this.readyState = 1;
        opened = true;
        this.emit('open');
        const reader = res.body.getReader(), text = new TextDecoder();
        const parse = eventParser((type, data) => this.emit(type, data), (ms) => { this.retryMs = ms; });
        for (let r; !(r = await reader.read()).done && !this.closed();) parse(text.decode(r.value, { stream: true }));
      } catch { /* reported below */ }
      if (this.closed()) return;
      // As browsers do: a connection that was open is made again, one that was refused is not.
      this.readyState = opened ? 0 : 2;
      this.emit('error');
      if (opened && !this.closed()) this.timer = setTimeout(() => this.connect(), this.retryMs);
    }
    private closed() { return (this.readyState as number) === 2; }
  };
}
