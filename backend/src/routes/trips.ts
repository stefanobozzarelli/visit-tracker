import { Router, Response } from 'express';
import { authMiddleware } from '../middleware/auth';
import { TripService } from '../services/TripService';
import { Request } from 'express';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { AppDataSource } from '../config/database';
import { TripAttachment } from '../entities/TripAttachment';
import { VisitService } from '../services/VisitService';
import { S3Service } from '../services/S3Service';
import { PermissionService } from '../services/PermissionService';
import { isPrivileged } from '../utils/access';
import { MAX_UPLOAD_BYTES } from '../config/uploads';

const router = Router();
const tripService = new TripService();
const visitService = new VisitService();
const s3Service = new S3Service();
const permissionService = new PermissionService();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES } });
const attRepo = () => AppDataSource.getRepository(TripAttachment);

// GET all trips — admins see all, sales_rep see only their own
router.get('/', authMiddleware, async (req: Request, res: Response) => {
  try {
    const trips = await tripService.getTrips(req.user!.id, req.user!.role);
    res.json({ success: true, data: trips });
  } catch (e) {
    console.error('GET /trips error:', e);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// GET single trip
router.get('/:id', authMiddleware, async (req: Request, res: Response) => {
  try {
    const trip = await tripService.getTripById(req.params.id, req.user!.id, req.user!.role);
    if (!trip) return res.status(404).json({ success: false, message: 'Trip not found' });
    res.json({ success: true, data: trip });
  } catch (e) {
    console.error('GET /trips/:id error:', e);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// GET the meetings (visits) filed in this trip, most recent first
router.get('/:id/visits', authMiddleware, async (req: Request, res: Response) => {
  try {
    const trip = await tripService.getTripById(req.params.id, req.user!.id, req.user!.role);
    if (!trip) return res.status(404).json({ success: false, message: 'Trip not found' });
    let visits = await visitService.getVisits({ trip_id: trip.id });
    if (!isPrivileged(req)) {
      const visible = await permissionService.getVisibleClients(req.user!.id);
      if (!visible.includes('*')) visits = visits.filter(v => visible.includes(v.client_id));
    }
    res.json({ success: true, data: visits });
  } catch (e) {
    console.error('GET /trips/:id/visits error:', e);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// ---- Trip attachments ----
router.get('/:id/attachments', authMiddleware, async (req: Request, res: Response) => {
  try {
    const trip = await tripService.getTripById(req.params.id, req.user!.id, req.user!.role);
    if (!trip) return res.status(404).json({ success: false, message: 'Trip not found' });
    const list = await attRepo().find({ where: { trip_id: trip.id }, relations: ['uploaded_by_user'], order: { created_at: 'DESC' } });
    res.json({ success: true, data: list.map(a => ({ id: a.id, filename: a.filename, file_size: a.file_size, created_at: a.created_at, uploaded_by: a.uploaded_by_user?.name || null })) });
  } catch (e) {
    res.status(500).json({ success: false, message: (e as Error).message });
  }
});

router.post('/:id/attachments', authMiddleware, upload.single('file'), async (req: Request, res: Response) => {
  try {
    const trip = await tripService.getTripById(req.params.id, req.user!.id, req.user!.role);
    if (!trip) return res.status(404).json({ success: false, message: 'Trip not found' });
    if (!req.file) return res.status(400).json({ success: false, message: 'No file provided' });
    const filename = req.file.originalname;
    const s3Key = `trip-attachments/${uuidv4()}.${filename.split('.').pop()}`;
    await s3Service.uploadFile(s3Key, req.file.buffer, req.file.mimetype);
    const att = await attRepo().save(attRepo().create({
      trip_id: trip.id, filename, file_size: req.file.size, s3_key: s3Key, uploaded_by_user_id: req.user!.id,
    }));
    res.json({ success: true, data: { id: att.id, filename: att.filename, file_size: att.file_size, created_at: att.created_at } });
  } catch (e) {
    console.error('POST /trips/:id/attachments error:', e);
    res.status(500).json({ success: false, message: (e as Error).message });
  }
});

router.get('/:id/attachments/:attachmentId/download', authMiddleware, async (req: Request, res: Response) => {
  try {
    const trip = await tripService.getTripById(req.params.id, req.user!.id, req.user!.role);
    if (!trip) return res.status(404).json({ success: false, message: 'Trip not found' });
    const att = await attRepo().findOne({ where: { id: req.params.attachmentId, trip_id: trip.id } });
    if (!att) return res.status(404).json({ success: false, message: 'Attachment not found' });
    const url = await s3Service.getDownloadUrl(att.s3_key);
    res.json({ success: true, data: { url, filename: att.filename } });
  } catch (e) {
    res.status(500).json({ success: false, message: (e as Error).message });
  }
});

router.delete('/:id/attachments/:attachmentId', authMiddleware, async (req: Request, res: Response) => {
  try {
    const trip = await tripService.getTripById(req.params.id, req.user!.id, req.user!.role);
    if (!trip) return res.status(404).json({ success: false, message: 'Trip not found' });
    const att = await attRepo().findOne({ where: { id: req.params.attachmentId, trip_id: trip.id } });
    if (!att) return res.status(404).json({ success: false, message: 'Attachment not found' });
    await s3Service.deleteFile(att.s3_key).catch(() => {});
    await attRepo().remove(att);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: (e as Error).message });
  }
});

// POST create trip
router.post('/', authMiddleware, async (req: Request, res: Response) => {
  try {
    const trip = await tripService.createTrip(req.body, req.user!.id);
    res.status(201).json({ success: true, data: trip });
  } catch (e) {
    console.error('POST /trips error:', e);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// PUT update trip
router.put('/:id', authMiddleware, async (req: Request, res: Response) => {
  try {
    const trip = await tripService.updateTrip(req.params.id, req.body, req.user!.id, req.user!.role);
    if (!trip) return res.status(404).json({ success: false, message: 'Trip not found' });
    res.json({ success: true, data: trip });
  } catch (e) {
    console.error('PUT /trips/:id error:', e);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// DELETE trip
router.delete('/:id', authMiddleware, async (req: Request, res: Response) => {
  try {
    const deleted = await tripService.deleteTrip(req.params.id, req.user!.id, req.user!.role);
    if (!deleted) return res.status(404).json({ success: false, message: 'Trip not found' });
    res.json({ success: true, message: 'Trip deleted' });
  } catch (e) {
    console.error('DELETE /trips/:id error:', e);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

export default router;
