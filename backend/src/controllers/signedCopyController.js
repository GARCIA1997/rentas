import { sendPrivateFile, uploadFiles } from '../middleware/upload.js';
import * as signedCopyService from '../services/signedCopyService.js';

export const uploadPages = uploadFiles('files', 15);

export const save = async (req, res, next) => {
  try {
    if (!req.files?.length) return res.status(400).json({ error: 'Adjunta el contrato firmado' });
    res.status(201).json(await signedCopyService.saveSignedCopy(req.params.id, req.files, req.user.id));
  } catch (error) {
    next(error);
  }
};

export const getFile = async (req, res, next) => {
  try {
    sendPrivateFile(res, await signedCopyService.getSignedCopyPath(req.params.id), 'application/pdf');
  } catch (error) {
    next(error);
  }
};

export const getMyFile = async (req, res, next) => {
  try {
    sendPrivateFile(res, await signedCopyService.getMySignedCopyPath(req.user.id, req.params.id), 'application/pdf');
  } catch (error) {
    next(error);
  }
};
