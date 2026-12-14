'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@astryxdesign/core/Button';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { maxOrderItems, maxOrderQuantity, type Course, type Order } from '@/contracts/orders';
import { priceLine, totals, type Product } from '@/contracts/revenue';
import { api, useAction } from '../client';
import { ContactPicker, type RecordOption } from '../crm/common';
import { Feedback, FormActions, Panel, SlideDrawer } from '../ui';
import { cash } from './common';

type Choice = { key: string; productId: string | null; quantity: number; courseId: string | null; trialDays: number };
const empty = (): Choice => ({ key: crypto.randomUUID(), productId: null, quantity: 1, courseId: null, trialDays: 0 });

export function BasketDrawer({ products, courses, close, saved }: {
  products: Product[]; courses: Course[]; close: () => void; saved: (order: Order) => void;
}) {
  const action = useAction();
  const [requestId] = useState(() => crypto.randomUUID());
  const [contact, setContact] = useState<RecordOption | null>(null);
  const [choices, setChoices] = useState<Choice[]>(() => [empty()]);
  const update = (key: string, patch: Partial<Choice>) => setChoices(rows => rows.map(r => r.key === key ? { ...r, ...patch } : r));
  const contactId = contact?.auxiliaryData?.id;
  const rows = choices.map(choice => {
    const product = products.find(p => p.id === choice.productId);
    return { ...choice, product, line: product && priceLine({ ...product, productId: product.id, quantity: choice.quantity }) };
  });
  const sum = totals(rows.flatMap(r => r.line ? [r.line] : []));
  const available = products.filter(p => !rows.some(r => r.productId === p.id));
  const currency = rows.find(r => r.product)?.product?.currency;
  const ready = !!contactId && !!currency && rows.every(r => r.line && r.line.total > 0 && Number.isInteger(r.quantity) &&
    r.quantity <= maxOrderQuantity && r.product?.currency === currency);
  const save = () => void action.run(async () => {
    if (!ready) throw new Error('Choose a customer and complete each order item.');
    const items = rows.map(({ productId, quantity, courseId, trialDays, line }) => ({ productId, quantity, courseId, trialDays, total: line!.total }));
    saved(await api<Order>('/revenue/orders', 'POST', { requestId, contactId, items, currency, total: sum.total }));
  }, 'Order and invoice created.');

  return <SlideDrawer title="New order" onClose={close} width={600}>
    <div className="ov-stack">
      <ContactPicker label="Customer" value={contact} onChange={setContact} isOptional={false} />
      {rows.map(({ key, product, productId, courseId, line, quantity, trialDays }, index) => {
        const matching = courses.filter(c => c.productId === productId);
        const course = matching.find(c => c.id === courseId);
        const otherCurrency = rows.find(r => r.key !== key && r.product)?.product?.currency;
        const options = products.filter(p => (p.id === productId || available.includes(p)) && (!otherCurrency || p.currency === otherCurrency));
        return <Panel key={key} title={`Item ${index + 1}${product && line ? ' · ' + cash(line.total, product.currency) : ''}`}
          action={rows.length > 1 ? <Button label={`Remove item ${index + 1}`} variant="ghost" onClick={() => setChoices(choices.filter(r => r.key !== key))} /> : null}>
          <div className="ov-stack">
            <Selector label={index ? `One-time product ${index + 1}` : 'One-time product'} hasClear value={productId}
              options={options.map(p => ({ value: p.id, label: p.name, description: cash(priceLine({ ...p, quantity: 1 }).total, p.currency) + ' including tax' }))}
              onChange={id => update(key, { productId: id ?? null, quantity: 1, courseId: null, trialDays: 0 })} />
            {matching.length ? <Selector label="Include course access" hasClear isOptional value={courseId} placeholder="Product only"
              options={matching.map(c => ({ value: c.id, label: c.title, description: `${c.days} days of access` }))}
              onChange={id => update(key, { courseId: id ?? null, trialDays: 0, quantity: 1 })} /> : null}
            {course ? <>
              <NumberInput label="Trial days before payment" min={0} max={Math.min(30, course.days)} value={trialDays} onChange={n => update(key, { trialDays: n ?? 0 })} />
              <Text color="secondary">One learner · {course.days} days after payment{trialDays ? ' · Trial starts immediately' : ''}</Text>
            </> : product ? <NumberInput label={`Quantity for ${product.name}`} min={1} max={maxOrderQuantity} value={quantity} onChange={n => update(key, { quantity: n ?? 1 })} /> : null}
          </div>
        </Panel>;
      })}
      <Button label="Add product" icon={<Plus size={16} />} onClick={() => setChoices([...choices, empty()])}
        isDisabled={rows.length >= maxOrderItems || rows.some(r => !r.product) || !available.some(p => p.currency === currency)} />
      {currency ? <Panel title={cash(sum.total, currency) + ' including tax'}>
        <Text>{cash(sum.subtotal, currency)} subtotal · {cash(sum.taxTotal, currency)} tax</Text>
        <Text color="secondary">Choose products in {currency}. All items share one invoice. Creating it does not charge a card.</Text>
        {rows.some(r => r.courseId) ? <Text>Any refund on this invoice stops access to all courses in the order.</Text> : null}
      </Panel> : null}
      <Feedback error={action.error} />
      <FormActions><Button label="Cancel" variant="ghost" onClick={close} />
        <Button label="Create order and invoice" variant="primary" isLoading={action.busy} isDisabled={!ready} onClick={save} />
      </FormActions>
    </div>
  </SlideDrawer>;
}
