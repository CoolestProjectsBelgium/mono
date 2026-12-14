import React, { useEffect, useRef, useState } from 'react';
import { ApiClient, useActionResponseHandler } from 'adminjs';
import type { ActionProps } from 'adminjs';
import {
  Box,
  Button,
  CheckBox,
  FormGroup,
  H4,
  Input,
  Label,
  Select,
  Text,
} from '@adminjs/design-system';
import type { AttachmentUploadFormData } from './handler.js';

const api = new ApiClient();

type SelectOption = { value: string; label: string };

// Replaces the Attachment resource's "Create new" form: instead of typing a
// file path, staff pick a project and a file. The file goes through the
// action handler to the API, which stores it (with a thumbnail) exactly like
// a participant's upload. The other fields stay editable afterwards via Edit.
const AttachmentUpload: React.FC<ActionProps> = ({ resource, action }) => {
  const handleResponse = useActionResponseHandler();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [projects, setProjects] = useState<SelectOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [project, setProject] = useState<SelectOption | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [internal, setInternal] = useState(false);

  useEffect(() => {
    const load = async () => {
      try {
        const response = await api.resourceAction({
          resourceId: resource.id,
          actionName: action.name,
          method: 'get',
        });
        const data = response.data as unknown as AttachmentUploadFormData;
        setProjects(
          data.projects.map((option) => ({
            value: String(option.id),
            label: `${option.name} (#${option.id})`,
          })),
        );
      } catch (err) {
        console.error('Failed to load projects:', err);
        setError('Unable to load the projects. Please retry.');
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [resource.id, action.name]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!project || !file) {
      setError('Choose a project and a file.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      // Multipart: AdminJS's router parses it with express-formidable, so the
      // handler gets the file spooled to a temp path (as for the asset pages).
      const formData = new FormData();
      formData.append('projectId', project.value);
      formData.append('confirmed', String(confirmed));
      formData.append('internal', String(internal));
      formData.append('file', file, file.name);

      const response = await api.resourceAction({
        resourceId: resource.id,
        actionName: action.name,
        method: 'post',
        data: formData,
      });
      handleResponse(response);
      const notice = (response.data as { notice?: { type?: string } }).notice;
      if (notice?.type === 'error') {
        setSubmitting(false);
      }
    } catch (err) {
      console.error('Failed to upload attachment:', err);
      setError(err instanceof Error ? err.message : 'Upload failed.');
      setSubmitting(false);
    }
  };

  if (loading) {
    return <Text>Loading...</Text>;
  }

  return (
    <Box as="form" variant="container" onSubmit={submit}>
      <H4>Upload an attachment</H4>
      <Text mb="xl">
        The file is stored with a thumbnail on the API server, the same way as a
        participant&apos;s own upload. The event&apos;s allowed file types and
        maximum size apply.
      </Text>

      <FormGroup>
        <Label required>Project</Label>
        <Select
          value={project}
          options={projects}
          onChange={(option: SelectOption | null) => setProject(option)}
          isClearable
        />
      </FormGroup>

      <FormGroup>
        <Label required htmlFor="attachment-file">
          File
        </Label>
        <Input
          id="attachment-file"
          ref={fileInputRef}
          type="file"
          onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
            setFile(event.target.files?.[0] ?? null)
          }
        />
      </FormGroup>

      <FormGroup>
        <CheckBox
          id="attachment-confirmed"
          checked={confirmed}
          onChange={() => setConfirmed(!confirmed)}
        />
        <Label inline htmlFor="attachment-confirmed" ml="default">
          Confirmed
        </Label>
      </FormGroup>

      <FormGroup>
        <CheckBox
          id="attachment-internal"
          checked={internal}
          onChange={() => setInternal(!internal)}
        />
        <Label inline htmlFor="attachment-internal" ml="default">
          Internal
        </Label>
      </FormGroup>

      {error && (
        <Text mb="lg" color="error">
          {error}
        </Text>
      )}

      <Button
        type="submit"
        variant="contained"
        disabled={submitting || !project || !file}
      >
        {submitting ? 'Uploading...' : 'Upload'}
      </Button>
    </Box>
  );
};

export default AttachmentUpload;
