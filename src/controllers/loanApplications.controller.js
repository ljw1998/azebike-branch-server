const archiver = require('archiver');
const loanApplicationsService = require('../services/loanApplications.service');
const { formatSuccessResponse, SuccessMessages } = require('../utils/helpers');

class LoanApplicationsController {
  async downloadDocuments(req, res, next) {
    try {
      const { ids, document_ids } = req.body;
      if ((!ids || !Array.isArray(ids) || ids.length === 0) && (!document_ids || !Array.isArray(document_ids) || document_ids.length === 0)) {
        return res.status(400).json({ success: false, message: 'Provide application IDs or document IDs' });
      }

      const appMap = await loanApplicationsService.getDocumentsForApplications(
        ids || [],
        document_ids || null
      );

      // Check if there are any documents
      const totalDocs = Object.values(appMap).reduce((sum, app) => sum + app.documents.length, 0);
      if (totalDocs === 0) {
        return res.status(400).json({ success: false, message: 'No documents found for the selected applications' });
      }

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="loan-documents.zip"');

      const archive = archiver('zip', { zlib: { level: 5 } });
      archive.on('error', (err) => { throw err; });
      archive.pipe(res);

      for (const [, appInfo] of Object.entries(appMap)) {
        for (const doc of appInfo.documents) {
          try {
            const blob = await loanApplicationsService.downloadFileFromStorage(doc.file_url);
            const buffer = Buffer.from(await blob.arrayBuffer());
            archive.append(buffer, { name: `${appInfo.folderName}/${doc.document_type}_${doc.file_name}` });
          } catch {
            // Skip files that fail to download
          }
        }
      }

      await archive.finalize();
    } catch (error) {
      next(error);
    }
  }

  async tabCounts(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const { search, loan_provider_id } = req.query;
      const counts = await loanApplicationsService.getTabCounts(branchId, { search, loan_provider_id });
      res.json(formatSuccessResponse({ message: SuccessMessages.FETCHED, data: counts }));
    } catch (error) { next(error); }
  }

  async list(req, res, next) {
    try {
      const { page, limit, status, loan_provider_id, sales_order_id, search } = req.query;
      const result = await loanApplicationsService.list({
        page: page ? parseInt(page) : undefined,
        limit: limit ? parseInt(limit) : undefined,
        status,
        loan_provider_id,
        branch_id: req.user.primaryBranchId,
        sales_order_id,
        search,
      });

      res.json(formatSuccessResponse({
        message: SuccessMessages.FETCHED,
        data: result.loanApplications,
        pagination: result.pagination,
      }));
    } catch (error) {
      next(error);
    }
  }

  async listGrouped(req, res, next) {
    try {
      const { page, limit, status, loan_provider_id, search } = req.query;
      const result = await loanApplicationsService.listGroupedBySalesOrder({
        page: page ? parseInt(page) : undefined,
        limit: limit ? parseInt(limit) : undefined,
        status,
        loan_provider_id,
        branch_id: req.user.primaryBranchId,
        search,
      });

      res.json(formatSuccessResponse({
        message: SuccessMessages.FETCHED,
        data: result.groups,
        pagination: result.pagination,
      }));
    } catch (error) {
      next(error);
    }
  }

  async getById(req, res, next) {
    try {
      const data = await loanApplicationsService.getById(req.params.id);

      res.json(formatSuccessResponse({
        message: SuccessMessages.FETCHED,
        data,
      }));
    } catch (error) {
      next(error);
    }
  }

  async create(req, res, next) {
    try {
      const data = await loanApplicationsService.create(req.body, req.user.id);

      res.status(201).json(formatSuccessResponse({
        message: 'Loan application created',
        data,
      }));
    } catch (error) {
      next(error);
    }
  }

  async update(req, res, next) {
    try {
      const data = await loanApplicationsService.update(req.params.id, req.body);

      res.json(formatSuccessResponse({
        message: SuccessMessages.UPDATED,
        data,
      }));
    } catch (error) {
      next(error);
    }
  }

  async updateReferenceNumber(req, res, next) {
    try {
      const data = await loanApplicationsService.updateReferenceNumber(
        req.params.id,
        req.body.reference_number
      );

      res.json(formatSuccessResponse({
        message: SuccessMessages.UPDATED,
        data,
      }));
    } catch (error) {
      next(error);
    }
  }

  async uploadDocuments(req, res, next) {
    try {
      const files = req.files || [];
      if (files.length === 0) {
        return res.status(400).json({ success: false, message: 'No files uploaded' });
      }

      // document_types comes as comma-separated string or array
      let documentTypes = req.body.document_types || [];
      if (typeof documentTypes === 'string') {
        documentTypes = documentTypes.split(',').map(t => t.trim());
      }

      const data = await loanApplicationsService.uploadDocuments(
        req.params.id,
        files,
        documentTypes,
        req.user.id
      );

      res.status(201).json(formatSuccessResponse({
        message: 'Documents uploaded',
        data,
      }));
    } catch (error) {
      next(error);
    }
  }

  async deleteDocument(req, res, next) {
    try {
      const data = await loanApplicationsService.deleteDocument(
        req.params.id,
        req.params.documentId
      );

      res.json(formatSuccessResponse({
        message: 'Document deleted',
        data,
      }));
    } catch (error) {
      next(error);
    }
  }

  async listByOrder(req, res, next) {
    try {
      const data = await loanApplicationsService.listByOrder(req.params.salesOrderId);

      res.json(formatSuccessResponse({
        message: SuccessMessages.FETCHED,
        data,
      }));
    } catch (error) {
      next(error);
    }
  }

  async submit(req, res, next) {
    try {
      const data = await loanApplicationsService.submit(
        req.params.id,
        req.body.notes,
        req.user.id
      );

      res.json(formatSuccessResponse({
        message: 'Loan application submitted to provider',
        data,
      }));
    } catch (error) {
      next(error);
    }
  }

  async branchSubmit(req, res, next) {
    try {
      const data = await loanApplicationsService.branchSubmit(req.params.id, req.body.notes, req.user.id);
      res.json(formatSuccessResponse({ message: 'Loan application submitted for HQ review', data }));
    } catch (error) { next(error); }
  }

  async branchCancel(req, res, next) {
    try {
      const data = await loanApplicationsService.branchCancel(req.params.id, req.user.id);
      res.json(formatSuccessResponse({ message: 'Loan application cancelled', data }));
    } catch (error) { next(error); }
  }

  async updateStatus(req, res, next) {
    try {
      const data = await loanApplicationsService.updateStatus(req.params.id, {
        status: req.body.status,
        reference_number: req.body.reference_number,
        rejection_reason: req.body.rejection_reason,
        notes: req.body.notes,
      });

      res.json(formatSuccessResponse({
        message: SuccessMessages.UPDATED,
        data,
      }));
    } catch (error) {
      next(error);
    }
  }
}

module.exports = new LoanApplicationsController();
