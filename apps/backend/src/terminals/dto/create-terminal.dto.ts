import { z } from 'zod';

export const CreateTerminalSchema = z.object({
  label: z.string().min(1),
});

export type CreateTerminalDto = z.infer<typeof CreateTerminalSchema>;
