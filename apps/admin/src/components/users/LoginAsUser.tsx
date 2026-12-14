import React, { useState } from 'react';
import { ApiClient, useNotice } from 'adminjs';
import type { ActionProps } from 'adminjs';
import {
  Box,
  Button,
  H4,
  Link,
  MessageBox,
  Text,
} from '@adminjs/design-system';
import type { LoginAsLink } from './login-as-handler.js';

const api = new ApiClient();

// "Log in as user" on a User record: creates a login link that works for a
// few minutes and lets the staff member open it in a new tab. The link is
// created only on the button click (each one is recorded in the audit log),
// and opened from a real link rather than window.open, which popup blockers
// stop after an await.
const LoginAsUser: React.FC<ActionProps> = ({ resource, action, record }) => {
  const addNotice = useNotice();
  const [link, setLink] = useState<LoginAsLink | null>(null);
  const [creating, setCreating] = useState(false);

  const params = record?.params ?? {};
  const name =
    [params.firstname, params.lastname].filter(Boolean).join(' ') ||
    `User ${record?.id ?? ''}`;

  const createLink = async () => {
    if (!record) {
      return;
    }
    setCreating(true);
    try {
      const response = await api.recordAction({
        resourceId: resource.id,
        recordId: record.id,
        actionName: action.name,
        method: 'post',
      });
      const data = response.data as {
        link?: LoginAsLink;
        notice?: { message: string; type: 'error' | 'success' };
      };
      if (data.notice) {
        addNotice(data.notice);
      }
      setLink(data.link ?? null);
    } catch (err) {
      console.error('Failed to create login link:', err);
      addNotice({ message: 'Could not create the link.', type: 'error' });
    } finally {
      setCreating(false);
    }
  };

  return (
    <Box variant="container">
      <H4>Log in as {name}</H4>
      <MessageBox
        mb="xl"
        variant="info"
        message="You will act as this participant in the registration app"
      >
        Everything you change there is saved as if they did it. Creating the
        link is recorded in the audit log under your account. Open it in a
        private window to keep it apart from your own browsing, and log out in
        the registration app when you are done.
      </MessageBox>

      {!link && (
        <Button variant="contained" onClick={createLink} disabled={creating}>
          {creating ? 'Creating link...' : 'Create login link'}
        </Button>
      )}

      {link && (
        <Box>
          <Text mb="default">
            The link works until {new Date(link.expiresAt).toLocaleTimeString()}
            .
          </Text>
          <Link href={link.url} target="_blank" rel="noopener noreferrer">
            Open the registration app as {name}
          </Link>
          <Text mt="lg" variant="sm">
            Right-click the link to open it in a private window.
          </Text>
        </Box>
      )}
    </Box>
  );
};

export default LoginAsUser;
