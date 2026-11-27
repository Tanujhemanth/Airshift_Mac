import test from 'node:test';
import assert from 'node:assert/strict';
import { AiEngine } from '../src/ai-engine.mjs';
import { createAssistant } from '../src/assistant.mjs';

function control() {
  return {
    handlers: {},
    addEventListener(event, handler) {
      this.handlers[event] = handler;
    },
  };
}

function setup(engine) {
  const button = control();
  const aiButton = control();
  const cancelButton = control();
  const form = { ...control(), querySelector: () => aiButton };
  const state = { answer: '', status: '' };
  const question = { value: 'HEPA filter' };
  const view = {
    question,
    button,
    cancelButton,
    form,
    showStatus: (value) => {
      state.status = value;
    },
    showAnswer: (value) => {
      state.answer = value;
    },
    context: () => ({
      place: 'Vijayawada',
      plan: { usual: '3 PM', usualMinutes: 30, alternative: '3 PM', alternativeMinutes: 10 },
      actions: [
        { action: 'Shorten outdoor time.', impact: 'Reduces estimated exposure.' },
        { action: 'Use a HEPA air cleaner in the room.', impact: 'Filters airborne particles.' },
        { action: 'Avoid idling.', impact: 'Reduces emissions.' },
      ],
    }),
  };
  const assistant = createAssistant(view, engine);
  return {
    assistant,
    button,
    aiButton,
    cancelButton,
    state,
    submit: (submitter) => form.handlers.submit({ preventDefault() {}, submitter }),
  };
}

function fakeModel(prompt) {
  const state = { destroyed: 0, started: 0 };
  return {
    state,
    api: {
      async availability() {
        return 'available';
      },
      async create() {
        state.started++;
        return {
          prompt,
          destroy() {
            state.destroyed++;
          },
        };
      },
    },
  };
}

test('instant answers never initialize a model', async () => {
  const model = fakeModel(async () => 'Use a HEPA air cleaner');
  const ui = setup(new AiEngine({ model: model.api }));
  await ui.assistant.check();
  await ui.submit(ui.button);
  assert.match(ui.state.answer, /Instant plan-based answer\nIndoor air/);
  assert.equal(model.state.started, 0);
});

test('Gemini answers are grounded and unsupported claims are suppressed', async () => {
  const model = fakeModel(async () => 'AQI will drop to zero tomorrow');
  const ui = setup(new AiEngine({ model: model.api }));
  await ui.assistant.check();
  await ui.submit(ui.aiButton);
  assert.match(ui.state.answer, /No additional supported explanation/);
  assert.doesNotMatch(ui.state.answer, /AQI will drop to zero/);
  assert.equal(model.state.destroyed, 1);
});

test('cancellation preserves the instant answer and ignores late model output', async () => {
  let complete;
  let started;
  const prompting = new Promise((resolve) => {
    started = resolve;
  });
  const model = fakeModel(() => {
    started();
    return new Promise((resolve) => {
      complete = resolve;
    });
  });
  const ui = setup(new AiEngine({ model: model.api }));
  await ui.assistant.check();
  const pending = ui.submit(ui.aiButton);
  await prompting;
  const quick = ui.state.answer;
  ui.cancelButton.handlers.click();
  complete('Use a HEPA air cleaner');
  await pending;
  assert.equal(ui.state.answer, quick);
  assert.equal(ui.button.disabled, false);
  assert.equal(ui.cancelButton.hidden, true);
  assert.equal(model.state.destroyed, 1);
});

test('Gemini failure retains the instant answer and permits fallback', async () => {
  const model = fakeModel(async () => {
    throw new Error('Unavailable');
  });
  const engine = new AiEngine({ model: model.api });
  const ui = setup(engine);
  await ui.assistant.check();
  await ui.submit(ui.aiButton);
  assert.match(ui.state.answer, /Instant plan-based answer/);
  assert.match(ui.state.answer, /Gemini Nano unavailable/);
  assert.equal(engine.nano, 'unavailable');
});

test('worker failure cleans up resources and keeps the instant answer', async () => {
  let terminated = 0;
  class FailingWorker {
    postMessage() {
      queueMicrotask(() => this.onmessage({ data: { error: 'Model unavailable' } }));
    }
    terminate() {
      terminated++;
    }
  }
  const engine = new AiEngine({ model: null, WorkerClass: FailingWorker });
  const ui = setup(engine);
  await ui.assistant.check();
  await ui.submit(ui.aiButton);
  assert.match(ui.state.answer, /Optional AI unavailable: Model unavailable/);
  assert.match(ui.state.answer, /Instant plan-based answer/);
  assert.equal(terminated, 1);
  assert.equal(engine.worker, null);
});

test('worker cancellation terminates the worker and preserves the instant answer', async () => {
  let terminated = 0;
  class PendingWorker {
    postMessage() {}
    terminate() {
      terminated++;
    }
  }
  const engine = new AiEngine({ model: null, WorkerClass: PendingWorker });
  const ui = setup(engine);
  await ui.assistant.check();
  const pending = ui.submit(ui.aiButton);
  const quick = ui.state.answer;
  ui.cancelButton.handlers.click();
  await pending;
  assert.equal(ui.state.answer, quick);
  assert.equal(terminated, 1);
  assert.equal(engine.worker, null);
});
