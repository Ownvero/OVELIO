'use client';

import { useState } from 'react';
import { CodeXml, ShieldCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { request, useAction, useFields } from './client';
import { Brand } from './shell';
import { Feedback } from './ui';

export function LoginForm({
  auth0Enabled = false,
  showDevLogin = false,
  devPreview = false,
  initialError,
}: {
  auth0Enabled?: boolean;
  showDevLogin?: boolean;
  devPreview?: boolean;
  initialError?: string;
}) {
  const router = useRouter();
  const [joining, setJoining] = useState(false);
  const invite = useFields({ name: '', code: '', password: '' });
  const acceptance = useAction();
  const { run, busy, error } = useAction();
  const devLogin = useAction();
  const { values, field } = useFields({ email: '', password: '' });
  return <main className="ov-login">
    <section className="ov-login-form">
      <Brand />
      <div className="ov-stack-sm"><Heading level={1}>Sign in</Heading><Text color="secondary">Use your Ownvero CRM workspace account.</Text></div>
      {auth0Enabled ? <div className="ov-stack-sm">
        <form method="GET" action="/api/auth/auth0/login">
          <Button
            type="submit"
            variant="primary"
            icon={<ShieldCheck size={16} />}
            label="Continue with Auth0"
            isDisabled={busy || devLogin.busy}
          />
        </form>
        <Divider />
      </div> : null}
      <form onSubmit={event => {
        event.preventDefault();
        void run(async () => {
          await request('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(values) });
          router.replace('/my-work');
          router.refresh();
        });
      }}>
        <TextInput label="Email address" type="email" autoComplete="username" isRequired hasAutoFocus={!auth0Enabled} {...field('email')} />
        <TextInput label="Password" type="password" autoComplete="current-password" isRequired {...field('password')} />
        <Feedback error={error || devLogin.error || initialError} />
        <Button type="submit" variant={auth0Enabled ? 'secondary' : 'primary'} label="Sign in" isLoading={busy} isDisabled={!values.email || !values.password || devLogin.busy} />
      </form>
      {!devPreview && <div className="ov-stack-sm">
        <Button label={joining ? 'Cancel invitation' : 'Use an invitation'} variant="ghost" onClick={() => setJoining(!joining)} />
        {joining && <form onSubmit={event => {
          event.preventDefault();
          void acceptance.run(async () => {
            await request('/api/auth/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(invite.values) });
            setJoining(false);
          }, 'Account created. Sign in with your invited email and new password.');
        }}>
          <TextInput label="Invitation code" type="password" autoComplete="off" isRequired {...invite.field('code')} />
          <TextInput label="Your name" autoComplete="name" isRequired {...invite.field('name')} />
          <TextInput label="New password" type="password" description="14 to 128 characters." autoComplete="new-password" isRequired {...invite.field('password')} />
          <Button type="submit" label="Join workspace" isLoading={acceptance.busy} />
        </form>}
        <Feedback error={acceptance.error} notice={acceptance.notice} />
      </div>}
      {showDevLogin ? <div className="ov-stack-sm">
        <Divider />
        <Text type="supporting" color="secondary">
          {devPreview
            ? 'Explore the workspace with sample data. Changes are temporary.'
            : 'Local developer sign-in is enabled for testing.'}
        </Text>
        <Button
          type="button"
          variant="secondary"
          icon={<CodeXml size={16} />}
          label="Sign in as test developer"
          isLoading={devLogin.busy}
          isDisabled={busy}
          onClick={() => void devLogin.run(async () => {
            await request('/api/auth/dev-login', { method: 'POST' });
            router.replace('/my-work');
            router.refresh();
          })}
        />
      </div> : null}
    </section>
    <div className="ov-login-art" aria-hidden="true">
      <svg viewBox="0 0 820 1000" preserveAspectRatio="xMidYMid slice" fill="none">
        <path d="M-100 920 860 -40 M-100 1110 860 150" stroke="#447365" />
        {Array.from({ length: 22 }, (_, index) =>
          <circle key={index} cx={740 - index * 22} cy={160 + index * 22} r="280" stroke="#98e8c8" strokeWidth="1.5" />)}
        <circle cx="278" cy="622" r="207" stroke="#97e2c2" strokeWidth="146" />
        <circle cx="278" cy="622" r="135" fill="#153830" />
        <circle cx="648" cy="252" r="48" fill="#f6bf74" />
      </svg>
    </div>
  </main>;
}
