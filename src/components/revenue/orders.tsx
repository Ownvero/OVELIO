'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@astryxdesign/core/Button';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { MediaItem } from '@/contracts';
import type { Course, CourseReport, DiscussionPost, Lesson, Order, OrderItem, Orders } from '@/contracts/orders';
import { priceLine, type Product } from '@/contracts/revenue';
import { api, date, useAction, useResource } from '../client';
import { BasketDrawer } from './basket';
import NextLink from '../intent-link';
import { useUser } from '../shell';
import { AsyncState, ConfirmDialog, Empty, Feedback, FormActions, PageHeader, Pager, Panel, Rows, SlideDrawer, StatusBadge, Tabs } from '../ui';
import { Referrals } from './referrals';
import { cash } from './common';

const views = ['Orders', 'Courses', 'Discussions', 'Partners'] as const;
const total = (product: Product) => priceLine({ name: product.name, quantity: 1, unitPrice: product.unitPrice, taxRate: product.taxRate }).total;

export function OrderDesk() {
  const user = useUser();
  if (user.role !== 'admin') return <Empty title="Administrator access required" description="Ask an administrator to manage orders and portal access." />;
  return <OrdersPage />;
}

function OrdersPage() {
  const [view, setView] = useState<typeof views[number]>('Orders');
  const [editing, setEditing] = useState<'order' | 'course' | null>(null);
  const [selected, setSelected] = useState<Order | null>(null);
  const [report, setReport] = useState<Course>();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const orders = useResource<Orders>(`/revenue/orders?${new URLSearchParams({ page: String(page), q: search })}`);
  const courses = useResource<{ items: Course[] }>('/revenue/courses');
  const products = useResource<{ items: Product[] }>('/revenue/products');
  const active = products.data?.items.filter(p => !p.archived && p.billing === 'one_time' && p.unitPrice > 0) ?? [];
  const open = view === 'Orders' ? 'order' : 'course';
  const refresh = () => { setEditing(null); setSelected(null); orders.refresh(); courses.refresh(); };
  const ready = !!(products.data && courses.data);
  const create = <Button label={open === 'order' ? 'New order' : 'New course'} icon={<Plus size={16} />} variant="primary"
    isDisabled={!ready || !active.length} onClick={() => setEditing(open)} />;
  return <div className="ov-stack">
    <PageHeader title="Orders" description="Invoice a customer, fulfil their purchase and manage course access." actions={view === 'Orders' || view === 'Courses' ? create : undefined} />
    <div className="ov-orders-tabs"><Tabs label="Order management" items={views} value={view} onChange={setView} /></div>
    <div className="ov-orders-select"><Selector label="Order management" value={view} options={views.map(value => ({ value, label: value }))}
      onChange={name => setView(name as typeof views[number])} /></div>
    {!ready ? <AsyncState loading={products.loading || courses.loading} error={products.error || courses.error} retry={() => { products.refresh(); courses.refresh(); }} /> :
      !active.length ? <Panel><NextLink href="/sales/products">Add a one-time product with a positive price to start.</NextLink></Panel> : null}
    {view === 'Partners' ? <Referrals /> : view === 'Discussions' ? <Moderation /> : view === 'Orders' ? <Panel>
      <div className="ov-toolbar">
        <form className="ov-actions" onSubmit={event => { event.preventDefault(); setSearch(query.trim()); setPage(1); }}>
          <TextInput label="Find an order" isLabelHidden value={query} placeholder="Name or reference" type="search" onChange={setQuery} />
          <Button label="Find orders" type="submit" />
        </form>
        <Button label="Refresh" variant="ghost" isLoading={orders.loading} onClick={refresh} />
      </div>
      {!orders.data ? <AsyncState loading={orders.loading} error={orders.error} retry={orders.refresh} /> :
        !orders.data.items.length ? <Empty title={search ? 'No matching orders' : 'No orders yet'} description={search ? 'Try the customer email or invoice number.' : 'Choose New order to invoice a customer. For a course, create the lessons first.'} /> :
          <Rows>{orders.data.items.map(order => <li key={order.id}>
            <span>
              <button type="button" className="ov-revenue-row-link" onClick={() => setSelected(order)}>{order.number} · {order.customer}</button>
              <Text type="supporting" color="secondary">{order.product}{order.items.length > 1 ? ` + ${order.items.length - 1} more` : order.course ? ` · ${order.course} · ${order.passed}/${order.lessons} complete` : ''}</Text>
            </span>
            <StatusBadge label={order.status} tone={order.status === 'Active' || order.status === 'Fulfilled' ? 'success' : 'neutral'} />
            <NextLink href={`/sales/invoices?invoice=${order.invoiceId}`}>{order.invoiceNumber}</NextLink>
            <strong>{cash(order.total, order.currency)}</strong>
          </li>)}</Rows>}
      {orders.data ? <Pager page={page} total={orders.data.total} limit={25} onPage={setPage} /> : null}
    </Panel> : courses.data ? <Panel title="Course catalogue" description="Choose a course when you create the order. Customers learn in their portal.">
      {!courses.data.items.length ? <Empty title="No courses yet" description="Attach lessons to a product and set the number of days customers have to complete them." /> :
        <Rows>{courses.data.items.map(course => <li key={course.id}><span><strong>{course.title}</strong>
          <Text color="secondary">{products.data?.items.find(p => p.id === course.productId)?.name ?? 'Product unavailable'}</Text></span>
          <Text>{course.lessons} {course.lessons === 1 ? 'lesson' : 'lessons'} · {course.days} days</Text>
          <Button label="Learner report" onClick={() => setReport(course)} />
        </li>)}</Rows>}
    </Panel> : null}
    {report ? <LearnerReport course={report} close={() => setReport(undefined)} /> : null}
    {editing === 'order' && courses.data ? <BasketDrawer products={active} courses={courses.data.items} close={() => setEditing(null)}
      saved={order => { refresh(); setSearch(''); setQuery(''); setPage(1); setSelected(order); }} /> : null}
    {editing === 'course' ? <CourseDrawer products={active} close={() => setEditing(null)} saved={refresh} /> : null}
    {selected ? <OrderDrawer order={selected} close={() => setSelected(null)} changed={refresh} /> : null}
  </div>;
}

function LearnerReport({ course, close }: { course: Course; close: () => void }) {
  const report = useResource<CourseReport>(`/revenue/courses/${course.id}/report`);
  const data = report.data;
  return <SlideDrawer title="Learner report" subtitle={course.title} onClose={close}>
    {!data ? <AsyncState loading={report.loading} error={report.error} retry={report.refresh} /> :
      !data.learners ? <Empty title="No current learners" description="This report includes members with an active term or trial." /> :
        <div className="ov-stack">
          <Panel title={`${data.certificates} of ${data.learners} learners certified`}>
            <Text color="secondary">Current members and trial learners only. Renewals keep past progress and attempts.</Text>
          </Panel>
          {data.lessons.map((lesson, index) => <Panel key={index} title={`${index + 1}. ${lesson.title}`} description={lesson.module}>
            <Text>{lesson.passed} completed · {lesson.attempts} attempts</Text>
            <Text color="secondary">Day {lesson.day} reached by {lesson.released} of {data.learners} learners</Text>
          </Panel>)}
        </div>}
  </SlideDrawer>;
}

const emptyLesson: Lesson = { title: '', module: '', day: 0, body: '', question: '', answer: '' };
function CourseDrawer({ products, close, saved }: {
  products: Product[]; close: () => void; saved: () => void;
}) {
  const action = useAction();
  const [productId, setProduct] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [days, setDays] = useState(30);
  const [lessons, setLessons] = useState<Lesson[]>([emptyLesson]);
  const [index, setIndex] = useState(0);
  const media = useResource<MediaItem[]>('/media');
  const images = media.data?.filter(f => f.id >= 1_000_000_000 && /^image\/(png|jpeg|gif|webp)$/.test(f.contentType)) ?? [];
  const resources = media.data?.filter(f => f.id >= 1_000_000_000 && f.contentType === 'application/pdf') ?? [];
  const item = lessons[index];
  const move = (target: number) => {
    const rows = [...lessons];
    rows.splice(index, 1);
    rows.splice(target, 0, item);
    setLessons(rows);
    setIndex(target);
  };
  const update = (patch: Partial<Lesson>) => setLessons(lessons.map((l, i) => i === index ? { ...l, ...patch } : l));
  const product = products.find(p => p.id === productId);
  const save = () => void action.run(async () => {
    if (!product) throw new Error('Choose a product.');
    const curriculum = lessons.map(l => ({ ...l, choices: l.choices?.filter(choice => choice.trim()) }));
    await api('/revenue/courses', 'POST', { productId, title, days, lessons: curriculum });
    saved();
  }, 'Course added to the catalogue.');
  return <SlideDrawer title="New course" onClose={close} width={600}>
    <div className="ov-stack">
      <Selector label="One-time product" hasClear value={productId} options={products.map(p => ({ value: p.id, label: p.name, description: cash(total(p), p.currency) + ' including tax' }))}
        onChange={id => setProduct(id ?? null)} />
      <TextInput label="Course title" value={title} onChange={setTitle} />
      <NumberInput label="Days of access after payment" min={1} max={3650} value={days} onChange={n => setDays(n ?? 1)} />
      <Panel title={`Lesson ${index + 1} of ${lessons.length}`}>
        <Selector label="Edit lesson" value={String(index)} options={lessons.map((l, i) => ({ value: String(i), label: `${i + 1}. ${l.title || 'Untitled lesson'}` }))}
          onChange={i => setIndex(Number(i))} />
        <TextInput label="Module" value={item.module} onChange={module => update({ module })} />
        <TextInput label="Lesson title" value={item.title} onChange={value => update({ title: value })} />
        <NumberInput label="Days after enrolment" min={0} max={days - 1} value={item.day} onChange={n => update({ day: n ?? 0 })} />
        <TextArea label="Lesson text" rows={5} value={item.body} onChange={body => update({ body })} />
        {images.length ? <Selector label="Public library image" isOptional hasClear value={item.image ?? null}
          options={images.map(f => ({ value: `/media/${f.uuid}/${f.filename}`, label: f.filename }))}
          onChange={value => update({ image: value || undefined })} /> :
          <Text color="secondary">{media.error || 'Upload a public image to Marketing → Media to illustrate a lesson.'}</Text>}
        {item.image ? <TextInput label="Image description" value={item.alt ?? ''} onChange={alt => update({ alt })} /> : null}
        {resources.length ? <Selector label="Public lesson notes (PDF)" isOptional hasClear value={item.resource ?? null}
          options={resources.map(f => ({ value: `/media/${f.uuid}/${f.filename}`, label: f.filename }))}
          onChange={value => update({ resource: value || undefined })} /> : null}
        <Text color="secondary">Only use public materials. Anyone with a library link can open the file.</Text>
        <TextInput label="Question" isOptional value={item.question} onChange={question => update({ question })} />
        {item.question || item.answer || item.choices ? <>
          <TextInput label="Correct answer" value={item.answer} onChange={answer => update({ answer })} />
          <TextArea label="Multiple-choice answers" isOptional rows={3} value={item.choices?.join('\n') ?? ''}
            onChange={value => update({ choices: value ? value.split('\n') : undefined })} />
          <Text color="secondary">Leave blank for a short answer or enter 2–8 choices, one per line, including the correct answer.</Text>
        </> : null}
        <FormActions>
          {lessons.length > 1 ? <>
            <Button label="Move earlier" variant="ghost" isDisabled={index === 0} onClick={() => move(index - 1)} />
            <Button label="Move later" variant="ghost" isDisabled={index === lessons.length - 1} onClick={() => move(index + 1)} />
          </> : null}
          {lessons.length > 1 ? <Button variant="ghost" label="Remove lesson" onClick={() => {
            setIndex(Math.max(0, index - 1)); setLessons(lessons.filter((_, i) => i !== index));
          }} /> : null}
          <Button label="Add lesson" isDisabled={lessons.length >= 50} onClick={() => {
            setIndex(lessons.length); setLessons([...lessons, { ...emptyLesson, module: lessons.at(-1)!.module, day: lessons.at(-1)!.day }]);
          }} />
        </FormActions>
      </Panel>
      <Text color="secondary">Check the lesson order before saving. Saved courses keep their original content for all learners. Create a new course for revisions.</Text>
      <Feedback error={action.error} />
      <FormActions><Button label="Cancel" variant="ghost" onClick={close} />
        <Button label="Save course" variant="primary" isLoading={action.busy}
          isDisabled={!product || !title.trim()} onClick={save} /></FormActions>
    </div>
  </SlideDrawer>;
}

function OrderDrawer({ order, close, changed }: { order: Order; close: () => void; changed: () => void }) {
  const action = useAction();
  const [code, setCode] = useState<string>();
  const [confirm, setConfirm] = useState<'invite' | 'revoke' | 'signout' | 'fulfil'>();
  const [item, setItem] = useState<OrderItem>();
  const labels = { invite: 'Issue code', revoke: 'Revoke access', signout: 'Sign customer out', fulfil: 'Mark fulfilled' };
  const messages = {
    invite: `Verify ${order.email} before sharing the code. This signs the customer out and replaces any previous code. Nothing is sent automatically.`,
    signout: 'This ends the customer’s session and invalidates unused codes for every order in their account.',
    fulfil: `Confirm that the customer has received ${item?.quantity} × ${item?.product}. This marks the item fulfilled.`,
    revoke: `The learner immediately loses access to ${item?.course}. If no payment has been recorded, this voids the entire invoice and stops all trials on this order. Record refunds separately.`,
  };
  const run = () => void action.run(async () => {
    const response = await api<{ code?: string }>(`/revenue/orders/${order.id}`, 'POST', { action: confirm, position: confirm === 'revoke' || confirm === 'fulfil' ? item?.position : undefined });
    setCode(response.code);
    if (confirm !== 'invite') changed();
    setConfirm(undefined);
  });
  return <SlideDrawer title={order.number} subtitle={order.customer} onClose={close}>
    <div className="ov-stack">
      <Panel title={order.items.length > 1 ? `${order.items.length} products` : order.product} description={cash(order.total, order.currency) + ' including tax'}>
        <div className="ov-actions ov-actions--between">
          <StatusBadge label={order.status} />
          <NextLink href={`/sales/invoices?invoice=${order.invoiceId}`}>View invoice {order.invoiceNumber}</NextLink>
        </div>
        <Text>Paid {cash(order.paid, order.currency)} · Refunded {cash(order.refunded, order.currency)}</Text>
      </Panel>
      {order.items.map(line => <Panel key={line.position} title={`${line.quantity} × ${line.product}`} description={cash(line.total, order.currency) + ' including tax'}>
        {order.items.length > 1 ? <StatusBadge label={line.status} /> : null}
        {line.status === 'Ready to fulfil' ? <Button label={labels.fulfil} variant="primary" onClick={() => { setItem(line); setConfirm('fulfil'); }} /> : null}
        {line.course ? <>
          <Text>{line.course} · {line.passed} of {line.lessons} lessons completed · {line.attempts} attempts</Text>
          {line.endsAt && ['Active', 'Trial'].includes(line.status) ? <Text>Access until {date(line.endsAt)}</Text> : null}
          {['Active','Trial','Awaiting payment'].includes(line.status) ? <Button variant="ghost" label={labels.revoke} onClick={() => { setItem(line); setConfirm('revoke'); }} /> : null}
          {line.status === 'Expired' ? <Text>To renew, create a new order for this course. The learner keeps their progress.</Text> : null}
        </> : null}
      </Panel>)}
      <Panel title="Customer portal" description={order.email}>
        <Text>Verify the customer’s identity. The code grants access to their purchases, course content, appointments and signed agreement summaries.</Text>
        <TextInput label="Sign-in address" isReadOnly value={new URL('/portal/access', window.location.origin).href} onChange={() => undefined} />
        {code ? <>
          <TextInput label="One-time code" isReadOnly value={code} onChange={() => undefined} />
          <Text color="secondary">Shown once. Share privately within 24 hours. Sessions last seven days.</Text>
        </> : null}
        <FormActions>
          <Button label={labels.signout} variant="ghost" onClick={() => setConfirm('signout')} />
          <Button label={labels.invite} onClick={() => setConfirm('invite')} />
        </FormActions>
      </Panel>
      <Feedback error={action.error} />
    </div>
    {confirm ? <ConfirmDialog title={labels[confirm] + '?'} description={messages[confirm]} actionLabel={labels[confirm]}
      destructive={confirm !== 'fulfil' && confirm !== 'invite'} busy={action.busy} onConfirm={run} onClose={() => setConfirm(undefined)} /> : null}
  </SlideDrawer>;
}

function Moderation() {
  const action = useAction();
  const [status, setStatus] = useState<'pending' | 'published'>('pending');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<{ id: string; decision: 'publish' | 'hide' }>();
  const queue = useResource<{ items: DiscussionPost[]; total: number }>(`/revenue/discussion?status=${status}&page=${page}`);
  const pending = status === 'pending';
  const publish = selected?.decision === 'publish';
  return <Panel title={pending ? 'Awaiting moderation' : 'Published contributions'}
    description="Check names, profiles and posts for private information. Only members of the same course can see approved posts."
    action={<Button label={pending ? 'Show published' : 'Show pending'} onClick={() => { setPage(1); setStatus(pending ? 'published' : 'pending'); }} />}>
    <Feedback error={action.error} />
    {!queue.data ? <AsyncState loading={queue.loading} error={queue.error} retry={queue.refresh} /> : <>
      {!queue.data.items.length ? <Empty title={pending ? 'No posts awaiting review' : 'No published posts'} /> : null}
      <Rows>{queue.data.items.map(post => <li key={post.id}>
        <span>
          <strong>{post.course} · {post.alias}</strong>
          <Text type="supporting" color="secondary">{post.email} · {date(post.createdAt)}</Text>
          {post.bio ? <Text type="supporting">{post.bio}</Text> : null}
          {post.parent ? <Text color="secondary">Reply to “{post.parent}”</Text> : null}
          <Text>{post.body}</Text>
        </span>
        <div className="ov-actions">
          <Button label="Hide" onClick={() => setSelected({ id: post.id, decision: 'hide' })} />
          {pending ? <Button label="Approve" onClick={() => setSelected({ id: post.id, decision: 'publish' })} /> : null}
        </div>
      </li>)}</Rows>
      <Pager page={page} limit={25} total={queue.data.total} onPage={setPage} />
    </>}
    {selected ? <ConfirmDialog title={publish ? 'Approve this contribution?' : 'Hide this contribution?'}
      description={publish ? 'The profile and post will be visible in this course.' : 'The post and any replies will be removed from the discussion.'}
      actionLabel={publish ? 'Approve post' : 'Hide post'} busy={action.busy} destructive={!publish} onClose={() => setSelected(undefined)}
      onConfirm={() => void action.run(async () => {
        const current = selected;
        setSelected(undefined);
        await api(`/revenue/discussion/${current.id}`, 'POST', { decision: current.decision });
        setPage(1); queue.refresh();
      })} /> : null}
  </Panel>;
}
