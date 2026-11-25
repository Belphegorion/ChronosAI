import { z } from 'zod';

export const UnavailableSlotSchema = z.object({
  day: z.number().int().min(1, 'Day must be between 1 and 7').max(7, 'Day must be between 1 and 7'),
  slot: z.number().int().min(0, 'Slot index must be >= 0').max(15, 'Slot index cannot exceed 15'),
});

export type UnavailableSlot = z.infer<typeof UnavailableSlotSchema>;

export const VenueTypeSchema = z.object({
  _id: z.string().optional(),
  id: z.string().optional(),
  institutionId: z.string().min(1, 'institutionId is required'),
  code: z.string().trim().min(2, 'Code must be at least 2 characters').max(30).toUpperCase(),
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  isSpecialized: z.boolean().default(false),
  createdAt: z.coerce.date().optional(),
  updatedAt: z.coerce.date().optional(),
});

export type VenueType = z.infer<typeof VenueTypeSchema>;

export const VenueSchema = z.object({
  _id: z.string().optional(),
  id: z.string().optional(),
  institutionId: z.string().min(1, 'institutionId is required'),
  code: z.string().trim().min(1, 'Venue code is required').max(30).toUpperCase(),
  name: z.string().trim().min(2, 'Venue name must be at least 2 characters').max(100),
  building: z.string().trim().min(1, 'Building is required').max(100),
  floor: z.number().int().min(-5).max(100).default(1),
  capacity: z.number().int().min(1, 'Capacity must be at least 1 seat (negative or zero capacity is invalid)').max(5000, 'Capacity cannot exceed 5000'),
  venueTypeId: z.string().min(1, 'venueTypeId is required'),
  equipmentTags: z.array(z.string().trim()).default([]),
  isSpare: z.boolean().default(false),
  unavailableSlots: z.array(UnavailableSlotSchema).default([]),
  createdAt: z.coerce.date().optional(),
  updatedAt: z.coerce.date().optional(),
});

export type Venue = z.infer<typeof VenueSchema>;
