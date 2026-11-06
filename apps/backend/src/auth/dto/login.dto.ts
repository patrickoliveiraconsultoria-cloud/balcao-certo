import { z } from 'zod';

export const LoginDtoSchema = z.object({
  login: z.string().min(1),
  password: z.string().min(1),
});

export type LoginDto = z.infer<typeof LoginDtoSchema>;
