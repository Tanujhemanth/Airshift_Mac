import { GEN_AI_INSTRUCTION } from './logic.mjs';
import { focusPassages, supportedPassage } from './plan-answer.mjs';

const aiOptions = {
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};
const nanoStates = new Set(['available', 'downloadable', 'downloading']);
const unavailableAnswer = 'No additional supported explanation was found. Use the plan-based answer above.';

/** Owns optional on-device models, not application or DOM state. */
export class AiEngine {
  constructor({ model = globalThis.LanguageModel, WorkerClass = globalThis.Worker } = {}) {
    this.model = model;
    this.WorkerClass = WorkerClass;
    this.nano = 'checking';
    this.worker = null;
    this.localReady = false;
  }

  get mode() {
    return nanoStates.has(this.nano) ? 'nano' : 'small';
  }

  get supported() {
    return this.mode === 'nano' || (typeof this.WorkerClass === 'function' && typeof WebAssembly !== 'undefined');
  }

  get ready() {
    return this.localReady || this.nano === 'available';
  }

  async check() {
    try {
      this.nano = this.model ? await this.model.availability(aiOptions) : 'unavailable';
    } catch {
      this.nano = 'unavailable';
    }
  }

  releaseWorker() {
    this.worker?.terminate();
    this.worker = null;
    this.localReady = false;
  }

  async nanoAnswer(question, facts, signal, showStatus) {
    const focused = focusPassages(question, facts);
    let session;
    try {
      showStatus('Preparing Gemini Nano…');
      session = await this.model.create({
        ...aiOptions,
        signal,
        initialPrompts: [
          {
            role: 'system',
            content:
              GEN_AI_INSTRUCTION +
              ' Select one exact contiguous excerpt of at least three words from the supplied evidence, or respond unknown.',
          },
        ],
        monitor(monitor) {
          monitor.addEventListener('downloadprogress', (event) => {
            if (!signal.aborted) showStatus('Downloading Gemini Nano · ' + Math.round(event.loaded * 100) + '%');
          });
        },
      });
      signal.throwIfAborted();
      showStatus('Gemini Nano is reading your plan…');
      const generated = await session.prompt(JSON.stringify({ question, evidence: focused }), { signal });
      signal.throwIfAborted();
      return supportedPassage(generated, focused) ?? unavailableAnswer;
    } finally {
      session?.destroy();
    }
  }

  /** Reuse an idle worker; cancellation or failures terminate it. */
  async smallAnswer(question, facts, signal, showStatus) {
    signal.throwIfAborted();
    if (!this.worker) {
      this.worker = new this.WorkerClass(new URL('./language-worker.mjs', import.meta.url), { type: 'module' });
    }
    const worker = this.worker;
    const answer = await workerAnswer(worker, question, facts, signal, showStatus);
    signal.throwIfAborted();
    this.localReady = true;
    // The worker returns an evidence passage or an explicit no-answer message.
    // Never display arbitrary worker-generated claims as grounded facts.
    return supportedPassage(answer, focusPassages(question, facts)) ?? unavailableAnswer;
  }

  async answer(mode, question, facts, runOptions) {
    const { signal, showStatus } = runOptions;
    if (mode === 'nano') {
      return this.nanoAnswer(question, facts, signal, showStatus);
    }
    showStatus(this.localReady ? 'Reading your plan…' : 'Loading the on-device model…');
    return this.smallAnswer(question, facts, signal, showStatus);
  }

  failure(mode, error) {
    if (mode === 'small') {
      this.releaseWorker();
      return 'Optional AI unavailable: ' + (error?.message || 'Model request failed.');
    }
    this.nano = 'unavailable';
    return 'Gemini Nano unavailable. You can retry with FLAN-T5.';
  }
}

/** One request owns the worker event handlers until it settles. */
function workerAnswer(worker, question, facts, signal, showStatus) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => finish(reject, new Error('The first model download timed out. You can retry on a faster connection.')),
      240000
    );
    function finish(callback, value) {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      worker.onmessage = null;
      worker.onerror = null;
      callback(value);
    }
    const abort = () => finish(reject, signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    worker.onerror = () => finish(reject, new Error('This browser could not start the local language model.'));
    worker.onmessage = ({ data }) => {
      if (data.progress) return showStatus(data.progress);
      if (data.error) return finish(reject, new Error(data.error));
      if (typeof data.answer === 'string') finish(resolve, data.answer);
    };
    try {
      worker.postMessage({ question, passages: facts });
    } catch (error) {
      finish(reject, error);
    }
  });
}
