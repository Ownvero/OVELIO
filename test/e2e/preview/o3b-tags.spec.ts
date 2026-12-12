import type { Page } from '@playwright/test';
import type { InboxThread, InboxThreadSummary } from '../../../src/contracts/crm';
import type { InboxTeam } from '../../../src/contracts/mailbox-team';
import { expect, horizontalOverflow, isPreviewRun, settle, test } from './fixtures';

test.skip(!isPreviewRun, 'Isolated embedded preview only');

// No provider account in preview. Exercise browser behaviour with a synthetic inbox as in IQ-26.
// test/unit/o3b-inbox-tags.test.ts covers the real route handlers, storage and mailbox access.
async function mailboxFixture(page: Page, canEditTags = true) {
  const summary: InboxThreadSummary = {
    mailboxId: '4a20b788-a9c1-452b-a615-b9a513abcdf1', threadId: 'abc+/?7', mailboxEmail: 'studio@example.test',
    id: 'message-1', subject: 'Confirm the site visit', snippet: 'Does Friday work?', direction: 'inbound', contactId: 1,
    fromEmail: 'ren@example.test', toEmails: 'studio@example.test', at: new Date().toISOString(), count: 1, unread: true,
    status: 'open', assigneeName: null, tags: ['Site visit'],
  };
  const team: InboxTeam = {
    status: 'open', assignee: null, canAssign: canEditTags, canChangeStatus: canEditTags, canEditTags,
    tags: summary.tags, assignmentOptions: [], notes: [],
  };
  const snapshot: InboxThread = {
    mailboxId: summary.mailboxId, threadId: summary.threadId, messages: [summary], unread: true, canReply: false, readVersion: '1',
  };
  const edits: unknown[] = [];
  await page.route(/\/api\/console\/sales\/inbox\/(threads|tags|thread|team)(?:\?|$)/, async route => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    if (pathname.endsWith('/tags')) return route.fulfill({ json: { items: [...team.tags, 'Other'] } });
    if (pathname.endsWith('/threads')) {
      const tag = searchParams.get('tag');
      return route.fulfill({ json: tag && !team.tags.includes(tag) ? [] : [summary] });
    }
    expect(searchParams.get('mailboxId')).toBe(summary.mailboxId);
    expect(searchParams.get('threadId')).toBe(summary.threadId);
    if (pathname.endsWith('/thread')) return route.fulfill({ json: snapshot });
    if (request.method() === 'PATCH') {
      const body = request.postDataJSON();
      edits.push(body);
      if (body.tag.action === 'add') team.tags.push(body.tag.label);
      else team.tags.splice(team.tags.indexOf(body.tag.label), 1);
    }
    return route.fulfill({ json: team });
  });
  return edits;
}

test('O3B-24 keyboard tagging, duplicate feedback, unread and tag filters and phone removal', async ({ page, guard }) => {
  const edits = await mailboxFixture(page);
  await page.goto('/sales/inbox?unread=true');
  const open = page.getByRole('button', { name: /Open conversation Confirm the site visit/ });
  await open.press('Enter');
  const drawer = page.getByRole('dialog', { name: 'Conversation', exact: true });
  const input = drawer.getByRole('textbox', { name: 'New conversation tag' });
  await input.fill('  First   visit  ');
  await input.press('Enter');
  const remove = drawer.getByRole('button', { name: 'Remove First visit' });
  await expect(remove).toBeVisible();
  await expect(input).toHaveValue('');
  await input.fill('FIRST visit');
  await expect(drawer.getByText('This conversation already has that tag.')).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Add tag' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await settle(page);
  const filter = page.getByRole('combobox', { name: /Conversation tag/ })
    .or(page.getByRole('button', { name: /^Conversation tag/ }));
  await filter.click();
  const combined = page.waitForRequest(request => {
    const url = new URL(request.url());
    return url.pathname.endsWith('/sales/inbox/threads') && url.searchParams.get('tag') === 'First visit' && url.searchParams.get('unread') === 'true';
  });
  await page.getByRole('option', { name: 'First visit' }).click();
  await combined;
  await expect(open).toBeVisible();
  expect(await horizontalOverflow(page)).toEqual([]);
  await open.click();
  await expect(remove).toBeVisible();
  expect(await drawer.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  await remove.press('Enter');
  await expect(remove).toHaveCount(0);
  await expect(input).toBeFocused();
  await drawer.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'No matching conversations', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(open).toBeVisible();
  expect(edits).toEqual([{ tag: { action: 'add', label: 'First visit' } }, { tag: { action: 'remove', label: 'First visit' } }]);
  expect(guard.problems()).toEqual([]);
});

test('O3B-24 a shared reader can filter from a thread tag while editing stays unavailable', async ({ page, guard }) => {
  const edits = await mailboxFixture(page, false);
  await page.goto('/sales/inbox');
  const filtered = page.waitForRequest(request => {
    const url = new URL(request.url());
    return url.pathname.endsWith('/sales/inbox/threads') && url.searchParams.get('tag') === 'Site visit';
  });
  await page.getByRole('button', { name: 'Site visit', exact: true }).press('Enter');
  await filtered;
  await page.getByRole('button', { name: /Open conversation Confirm the site visit/ }).click();
  const tags = page.getByRole('group', { name: 'Conversation tags' });
  await expect(tags).toContainText('Site visit');
  await expect(tags).toContainText('Only the mailbox owner or assignee can edit tags.');
  await expect(tags.getByRole('button')).toHaveCount(0);
  await expect(tags.getByRole('textbox')).toHaveCount(0);
  expect(edits).toEqual([]);
  expect(guard.problems()).toEqual([]);
});
