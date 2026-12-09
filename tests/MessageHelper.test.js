const Test = require('node:test');
const Assert = require('node:assert/strict');
const MessageHelper = require('../public/Scripts/Presentation/MessageHelper');

Test('TokenizeMessageLinks detects http, https, and www links cleanly', () => {
  const Tokens = MessageHelper.TokenizeMessageLinks('Bak https://abalone.example.com/oyun ve www.google.com/search?q=1');
  Assert.deepEqual(Tokens, [
    { Type: 'text', Text: 'Bak ' },
    { Type: 'link', Text: 'https://abalone.example.com/oyun', Href: 'https://abalone.example.com/oyun' },
    { Type: 'text', Text: ' ve ' },
    { Type: 'link', Text: 'www.google.com/search?q=1', Href: 'https://www.google.com/search?q=1' }
  ]);
});

Test('TokenizeMessageLinks trims trailing punctuation while keeping balanced parens', () => {
  const ParenSentence = MessageHelper.TokenizeMessageLinks('(https://example.com/test).');
  Assert.deepEqual(ParenSentence, [
    { Type: 'text', Text: '(' },
    { Type: 'link', Text: 'https://example.com/test', Href: 'https://example.com/test' },
    { Type: 'text', Text: ').' }
  ]);

  const WikiUrl = MessageHelper.TokenizeMessageLinks('https://en.wikipedia.org/wiki/Abalone_(board_game), oku');
  Assert.deepEqual(WikiUrl, [
    {
      Type: 'link',
      Text: 'https://en.wikipedia.org/wiki/Abalone_(board_game)',
      Href: 'https://en.wikipedia.org/wiki/Abalone_(board_game)'
    },
    { Type: 'text', Text: ', oku' }
  ]);
});

Test('TokenizeMessageLinks ignores dot typos and embedded www tokens', () => {
  const Plain = MessageHelper.TokenizeMessageLinks('selam.naber v2.0 foo.www.bar.com');
  Assert.deepEqual(Plain, [
    { Type: 'text', Text: 'selam.naber v2.0 foo.www.bar.com' }
  ]);
});

Test('NormalizeSafeHref rejects unsafe protocols and invalid hosts', () => {
  Assert.equal(MessageHelper.NormalizeSafeHref('javascript:alert(1)'), null);
  Assert.equal(MessageHelper.NormalizeSafeHref('data:text/html,<script>'), null);
  Assert.equal(MessageHelper.NormalizeSafeHref('http://invalidhost'), null);
  Assert.equal(MessageHelper.NormalizeSafeHref('http://localhost:3000/?room=AB12CD'), 'http://localhost:3000/?room=AB12CD');
});

Test('RenderMessageText builds safe DOM nodes without HTML injection', () => {
  const PrevDocument = global.document;
  function CreateMockEl(TagName) {
    const Node = {
      TagName,
      className: '',
      href: '',
      target: '',
      rel: '',
      _textContent: '',
      Children: [],
      appendChild(Child) {
        this.Children.push(Child);
        return Child;
      }
    };
    Object.defineProperty(Node, 'textContent', {
      get() {
        return this._textContent;
      },
      set(Val) {
        this._textContent = String(Val);
        if (this._textContent === '') this.Children = [];
      }
    });
    return Node;
  }

  global.document = {
    createElement: (Tag) => CreateMockEl(Tag),
    createTextNode: (Text) => ({ NodeType: 3, Text })
  };

  try {
    const Container = CreateMockEl('div');
    MessageHelper.RenderMessageText(Container, '<img src=x> https://example.com/a?x=1');
    Assert.equal(Container.Children.length, 2);
    Assert.deepEqual(Container.Children[0], { NodeType: 3, Text: '<img src=x> ' });
    Assert.equal(Container.Children[1].TagName, 'a');
    Assert.equal(Container.Children[1].className, 'msg-link');
    Assert.equal(Container.Children[1].href, 'https://example.com/a?x=1');
    Assert.equal(Container.Children[1].target, '_blank');
    Assert.equal(Container.Children[1].rel, 'noopener noreferrer');
    Assert.equal(Container.Children[1].textContent, 'https://example.com/a?x=1');
  } finally {
    global.document = PrevDocument;
  }
});

Test('AttachLongPressCopy triggers on hold, cancels on move, and suppresses post-hold click', async () => {
  const PrevNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const PrevDocDesc = Object.getOwnPropertyDescriptor(globalThis, 'document');
  let CopiedText = null;

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      clipboard: {
        writeText: async (Text) => {
          CopiedText = Text;
        }
      }
    }
  });
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {}
  });

  function CreateClassList() {
    const SetObj = new Set();
    return {
      add: (Cls) => SetObj.add(Cls),
      remove: (Cls) => SetObj.delete(Cls),
      contains: (Cls) => SetObj.has(Cls)
    };
  }

  function CreateEventTarget(Extra = {}) {
    const Listeners = new Map();
    return {
      ...Extra,
      addEventListener(Type, Handler, Capture = false) {
        Listeners.set(`${Type}:${Boolean(Capture)}`, Handler);
      },
      removeEventListener(Type, Handler, Capture = false) {
        if (Listeners.get(`${Type}:${Boolean(Capture)}`) === Handler) {
          Listeners.delete(`${Type}:${Boolean(Capture)}`);
        }
      },
      dispatch(Type, EventObj, Capture = false) {
        const Handler = Listeners.get(`${Type}:${Boolean(Capture)}`);
        if (Handler) Handler(EventObj);
      }
    };
  }

  const Bubble = {
    dataset: { copyText: 'Selam https://example.com' },
    classList: CreateClassList(),
    closest: (Sel) => (Sel === '[data-copy-text]' ? Bubble : null)
  };
  const Container = CreateEventTarget({
    contains: (Node) => Node === Bubble
  });

  let OnCopiedCalls = 0;
  const Detach = MessageHelper.AttachLongPressCopy(Container, {
    HoldMs: 30,
    MoveThresholdPx: 8,
    OnCopied: () => { OnCopiedCalls += 1; }
  });

  try {
    // 1. Scroll cancels press
    Container.dispatch('pointerdown', { pointerId: 1, pointerType: 'touch', button: 0, clientX: 10, clientY: 10, target: Bubble });
    Container.dispatch('pointermove', { pointerId: 1, clientX: 10, clientY: 30 });
    await new Promise((R) => setTimeout(R, 45));
    Assert.equal(CopiedText, null);
    Assert.equal(OnCopiedCalls, 0);

    // 2. Hold triggers copy and suppresses subsequent click
    Container.dispatch('pointerdown', { pointerId: 2, pointerType: 'touch', button: 0, clientX: 10, clientY: 10, target: Bubble });
    await new Promise((R) => setTimeout(R, 50));
    Assert.equal(CopiedText, 'Selam https://example.com');
    Assert.equal(OnCopiedCalls, 1);

    let Prevented = false;
    let Stopped = false;
    Container.dispatch('pointerup', { pointerId: 2 });
    Container.dispatch('click', {
      preventDefault: () => { Prevented = true; },
      stopPropagation: () => { Stopped = true; }
    }, true);
    Assert.equal(Prevented, true);
    Assert.equal(Stopped, true);
  } finally {
    Detach();
    if (PrevNavDesc) Object.defineProperty(globalThis, 'navigator', PrevNavDesc);
    else delete globalThis.navigator;
    if (PrevDocDesc) Object.defineProperty(globalThis, 'document', PrevDocDesc);
    else delete globalThis.document;
  }
});

Test('CreateChatScrollController preserves scroll state, tracks unread count, and resets on bottom', () => {
  function CreateClassList(Initial = []) {
    const SetObj = new Set(Initial);
    return {
      add: (Cls) => SetObj.add(Cls),
      remove: (Cls) => SetObj.delete(Cls),
      toggle: (Cls, Force) => {
        if (Force === undefined) {
          if (SetObj.has(Cls)) SetObj.delete(Cls);
          else SetObj.add(Cls);
        } else if (Force) {
          SetObj.add(Cls);
        } else {
          SetObj.delete(Cls);
        }
      },
      contains: (Cls) => SetObj.has(Cls)
    };
  }

  function CreateMockElement(Extra = {}) {
    const Listeners = new Map();
    return {
      ...Extra,
      addEventListener(Type, Handler) {
        Listeners.set(Type, Handler);
      },
      removeEventListener(Type, Handler) {
        if (Listeners.get(Type) === Handler) Listeners.delete(Type);
      },
      dispatch(Type, Ev = {}) {
        const Handler = Listeners.get(Type);
        if (Handler) Handler(Ev);
      }
    };
  }

  const Box = CreateMockElement({
    scrollHeight: 1000,
    clientHeight: 400,
    scrollTop: 600,
    scrollTo({ top }) {
      this.scrollTop = top;
    }
  });
  const Button = CreateMockElement({ classList: CreateClassList(['hidden']) });
  const Badge = { textContent: '0', classList: CreateClassList(['hidden']) };

  const Ctrl = MessageHelper.CreateChatScrollController(Box, Button, Badge, {
    FollowThresholdPx: 56,
    ShowButtonThresholdPx: 100
  });

  try {
    Assert.equal(Ctrl.IsFollowingBottom(), true);
    Assert.equal(Button.classList.contains('hidden'), true);

    // User scrolls up to read older messages
    Box.scrollTop = 200;
    Box.dispatch('scroll');
    Assert.equal(Ctrl.IsFollowingBottom(), false);
    Assert.equal(Button.classList.contains('hidden'), false);
    Assert.equal(Badge.classList.contains('hidden'), true);

    // Incoming messages arrive while reading above
    Ctrl.NotifyNewMessages(2);
    Assert.equal(Ctrl.GetUnreadCount(), 2);
    Assert.equal(Badge.classList.contains('hidden'), false);
    Assert.equal(Badge.textContent, '2');

    // Over 99 unread messages caps display at 99+
    Ctrl.NotifyNewMessages(100);
    Assert.equal(Badge.textContent, '99+');

    // Clicking button jumps to bottom and resets unread state
    Button.dispatch('click');
    Assert.equal(Box.scrollTop, 1000);
    Assert.equal(Ctrl.GetUnreadCount(), 0);
    Assert.equal(Ctrl.IsFollowingBottom(), true);
    Assert.equal(Button.classList.contains('hidden'), true);
    Assert.equal(Badge.classList.contains('hidden'), true);

    // Scrolling up again and manually returning to bottom also clears unread
    Box.scrollTop = 100;
    Box.dispatch('scroll');
    Ctrl.NotifyNewMessages(1);
    Assert.equal(Ctrl.GetUnreadCount(), 1);

    Box.scrollTop = 580;
    Box.dispatch('scroll');
    Assert.equal(Ctrl.GetUnreadCount(), 0);
    Assert.equal(Ctrl.IsFollowingBottom(), true);
    Assert.equal(Button.classList.contains('hidden'), true);
  } finally {
    Ctrl.Destroy();
  }
});
