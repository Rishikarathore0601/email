const express = require('express');
const router = express.Router();
const contactController = require('../controllers/contact.controller');
const authMiddleware = require('../middleware/auth');

router.use(authMiddleware);

router.get('/', contactController.getContacts);
router.get('/segments', contactController.getSegmentsMetadata);
router.post('/', contactController.addContact);
router.put('/:id', contactController.editContact);
router.delete('/:id', contactController.deleteContact);
router.post('/bulk-delete', contactController.bulkDeleteContacts);
router.post('/import', contactController.importCSV);
router.get('/export', contactController.exportCSV);

module.exports = router;
