import { strict as assert } from 'node:assert';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

import type { BinaryNode } from 'baileys';

// Exercise the installed upstream patch, including its offline queue, without opening a WhatsApp connection.
const source = readFileSync('node_modules/baileys/lib/Socket/messages-recv.js', 'utf8');
function section(start: string, end: string) {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first);
  assert.ok(first >= 0 && last > first, `Missing Baileys patch section: ${start}`);
  return source.slice(first, last);
}

function fixture(failedIds: string[] = []) {
  const ws = Object.assign(new EventEmitter(), { isOpen: true });
  const sent: BinaryNode[] = [];
  const errors: string[] = [];
  const events: string[] = [];
  const context = {
    ws,
    sendNode: async (node: BinaryNode) => {
      events.push(node.attrs.id);
      if (failedIds.includes(node.attrs.id)) throw new Error('test send failure');
      sent.push(JSON.parse(JSON.stringify(node)));
    },
    logger: { debug: () => undefined },
    onUnexpectedError: (_error: unknown, where: string) => errors.push(where),
    ev: { buffer: () => undefined, flush: () => undefined },
    handleMessage: async () => undefined,
    handleCall: async () => undefined,
    handleReceipt: async () => undefined,
    handleNotification: async () => undefined,
  };
  runInNewContext(
    [
      section('    const sendMessageAck =', '    const rejectCall ='),
      section('    const handleStatus =', '    const handleNotification ='),
      section('    const processNodeWithBuffer =', '    // recv a message'),
      section("    ws.on('CB:status'", "    ws.on('CB:ack,class:message'"),
    ].join('\n'),
    context,
  );
  const dispatch = async (attrs: Record<string, string>) => {
    await ws.listeners('CB:status')[0]({ tag: 'status', attrs });
    await new Promise<void>((resolve) => setImmediate(resolve));
  };
  return { ws, sent, errors, events, dispatch };
}

test('upstream patch ACKs live statuses with all transport attributes and no error code', async () => {
  const { ws, sent, dispatch } = fixture();
  assert.equal(ws.listenerCount('CB:status'), 1);
  await dispatch({ id: 'live', from: 'status@broadcast', type: 'media', participant: 'sender', recipient: 'self' });
  assert.deepEqual(sent, [
    {
      tag: 'ack',
      attrs: {
        id: 'live',
        to: 'status@broadcast',
        class: 'status',
        participant: 'sender',
        recipient: 'self',
        type: 'media',
      },
    },
  ]);
});

test('upstream offline queue ACKs pending and repeated statuses in order', async () => {
  const { sent, events, dispatch } = fixture();
  await dispatch({ id: 'one', from: 'status@broadcast', type: 'text', offline: 'true' });
  await dispatch({ id: 'two', from: 'status@broadcast', type: 'media', offline: 'true' });
  await dispatch({ id: 'one', from: 'status@broadcast', type: 'text', offline: 'true' });
  assert.deepEqual(events, ['one', 'two', 'one']);
  assert.equal(sent.length, 3);
  assert.equal(sent[0].attrs.offline, undefined);
});

test('failed offline ACK does not strand later offline statuses', async () => {
  const { sent, errors, dispatch } = fixture(['failed']);
  await dispatch({ id: 'failed', from: 'status@broadcast', offline: 'true' });
  await dispatch({ id: 'next', from: 'status@broadcast', offline: 'true' });
  assert.deepEqual(errors, ['acking status']);
  assert.deepEqual(
    sent.map((node) => node.attrs.id),
    ['next'],
  );
});

test('failed live ACK is caught rather than escaping the event handler', async () => {
  const { sent, errors, dispatch } = fixture(['failed']);
  await dispatch({ id: 'failed', from: 'status@broadcast', type: 'text' });
  assert.equal(sent.length, 0);
  assert.deepEqual(errors, ['acking status']);
});
