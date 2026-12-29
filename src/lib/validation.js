import { z } from 'zod';

export const uuid = z.uuid('Invalid id');
export const dateOnly = z.iso.date('Use the format YYYY-MM-DD');
export const idParams = z.object({ id: uuid });
