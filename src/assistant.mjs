import { AiEngine } from './ai-engine.mjs';
import { evidenceFor, instantAnswer } from './plan-answer.mjs';

function availabilityMessage(ready, engine) {
  if (!ready) return 'Load a valid air-quality plan first.';
  if (!engine.supported) return 'Instant answers ready. This browser cannot run the local AI model.';
  if (engine.ready) return 'Instant answers and on-device AI are ready.';
  return 'Instant answers are ready. GenAI is optional and may require a first-time model download.';
}

/** Coordinates the assistant UI; inference is delegated to AiEngine. */
class AssistantController {
  constructor(view, engine) {
    this.view = view;
    this.engine = engine;
    this.aiButton = view.form.querySelector('#askGenAi');
    this.active = null;
    view.cancelButton.addEventListener('click', () => this.reset({ keepAnswer: true }));
    view.form.addEventListener('submit', (event) => this.ask(event));
  }

  sync() {
    if (this.active) return;
    const { button, cancelButton, context, showStatus } = this.view;
    const ready = Boolean(context());
    button.disabled = !ready;
    button.textContent = 'Ask instantly';
    this.aiButton.disabled = !ready || !this.engine.supported || this.engine.nano === 'checking';
    this.aiButton.textContent = 'Ask with GenAI';
    cancelButton.hidden = true;
    showStatus(availabilityMessage(ready, this.engine));
  }

  async check() {
    await this.engine.check();
    this.sync();
  }

  reset({ keepAnswer = false } = {}) {
    const pending = this.active;
    this.active = null;
    if (pending) {
      pending.controller.abort();
      if (pending.mode === 'small') this.engine.releaseWorker();
    }
    if (!keepAnswer) this.view.showAnswer('');
    this.sync();
  }

  beginRun() {
    const run = { controller: new AbortController(), mode: this.engine.mode };
    this.active = run;
    this.view.button.disabled = true;
    this.aiButton.disabled = true;
    this.view.cancelButton.hidden = false;
    return run;
  }

  isCurrent(run) {
    return this.active === run && !run.controller.signal.aborted;
  }

  async runOptional(question, facts, quick) {
    const run = this.beginRun();
    const { showAnswer, showStatus } = this.view;
    const label = run.mode === 'nano' ? 'Gemini Nano' : 'FLAN-T5 · grounded in your plan';
    try {
      const answer = await this.engine.answer(run.mode, question, facts, {
        signal: run.controller.signal,
        showStatus: (message) => {
          if (this.isCurrent(run)) showStatus(message);
        },
      });
      if (this.isCurrent(run)) showAnswer(quick + '\n\n' + label + '\n' + answer);
    } catch (error) {
      if (this.isCurrent(run)) {
        showAnswer(quick + '\n\n' + this.engine.failure(run.mode, error));
      }
    } finally {
      if (this.active === run) {
        this.active = null;
        this.sync();
      }
    }
  }

  async ask(event) {
    event.preventDefault();
    const selected = this.view.context();
    const question = this.view.question.value.trim();
    if (!selected || !question || this.active) return;
    const facts = evidenceFor(selected);
    const quick = 'Instant plan-based answer\n' + instantAnswer(question, facts);
    this.view.showAnswer(quick);
    if (event.submitter !== this.aiButton || this.aiButton.disabled) return;
    await this.runOptional(question, facts, quick);
  }
}

/** Connect the assistant to existing controls; optional engine injection enables isolated tests. */
export function createAssistant(view, engine = new AiEngine()) {
  const controller = new AssistantController(view, engine);
  return {
    reset: (options) => controller.reset(options),
    sync: () => controller.sync(),
    check: () => controller.check(),
  };
}
