const supabase = require('../config/database');
const { PAGINATION, LOAN_STATUSES, LOAN_STATUS_TRANSITIONS } = require('../config/constants');
const { NotFoundError, BadRequestError } = require('../utils/errors');
const { storageBuckets } = require('../config/storage');
const { generateFilename } = require('../middleware/upload.middleware');
const notificationsService = require('./notifications.service');

class LoanApplicationsService {
  /**
   * Get tab counts for loan applications by status.
   */
  async getTabCounts(branchId, { search, loan_provider_id } = {}) {
    // Get all sales order IDs for this branch first
    const { data: branchOrders } = await supabase
      .from('sales_orders')
      .select('id')
      .eq('branch_id', branchId);

    const soIds = (branchOrders || []).map(o => o.id);
    if (soIds.length === 0) return {};

    let query = supabase
      .from('loan_applications')
      .select('status')
      .in('sales_order_id', soIds);

    if (search) query = query.or(`applicant_name.ilike.%${search}%,applicant_ic_number.ilike.%${search}%`);
    if (loan_provider_id) query = query.eq('loan_provider_id', loan_provider_id);

    const { data, error } = await query;
    if (error) throw error;

    const counts = {};
    for (const row of (data || [])) {
      counts[row.status] = (counts[row.status] || 0) + 1;
    }
    return counts;
  }

  /**
   * List loan applications with filters and pagination
   */
  async list({ page = PAGINATION.DEFAULT_PAGE, limit = PAGINATION.DEFAULT_LIMIT, status, loan_provider_id, branch_id, sales_order_id, search } = {}) {
    const safeLimit = Math.min(limit, 500);
    const offset = (page - 1) * safeLimit;

    // If branch_id filter, get SO IDs for this branch first
    let branchSoIds = null;
    if (branch_id) {
      const { data: branchOrders } = await supabase
        .from('sales_orders')
        .select('id')
        .eq('branch_id', branch_id);
      branchSoIds = (branchOrders || []).map(o => o.id);
      if (branchSoIds.length === 0) {
        return { data: [], pagination: { page, limit: safeLimit, totalItems: 0, totalPages: 0, hasNextPage: false, hasPrevPage: false } };
      }
    }

    let query = supabase
      .from('loan_applications')
      .select(`
        *,
        loan_providers:loan_provider_id(id, name, code),
        sales_orders:sales_order_id(id, order_ref, branch_id, branches:branch_id(id, name, code), customers:customer_id(id, name))
      `, { count: 'exact' });

    if (branchSoIds) {
      query = query.in('sales_order_id', branchSoIds);
    }

    if (status) {
      const statuses = status.split(',').map((s) => s.trim()).filter(Boolean);
      if (statuses.length === 1) query = query.eq('status', statuses[0]);
      else if (statuses.length > 1) query = query.in('status', statuses);
    }

    if (loan_provider_id) {
      query = query.eq('loan_provider_id', loan_provider_id);
    }

    if (sales_order_id) {
      query = query.eq('sales_order_id', sales_order_id);
    }

    if (search) {
      // Search by applicant name, IC, or SO order_ref
      // First check if any SO matches, then combine
      const { data: matchingSOs } = await supabase
        .from('sales_orders')
        .select('id')
        .ilike('order_ref', `%${search}%`);

      const soIds = (matchingSOs || []).map(so => so.id);

      if (soIds.length > 0) {
        // Match applicant fields OR matching SO IDs
        query = query.or(`applicant_name.ilike.%${search}%,applicant_ic_number.ilike.%${search}%,sales_order_id.in.(${soIds.join(',')})`);
      } else {
        query = query.or(`applicant_name.ilike.%${search}%,applicant_ic_number.ilike.%${search}%`);
      }
    }

    query = query
      .order('sales_order_id', { ascending: false })
      .order('created_at', { ascending: false })
      .range(offset, offset + safeLimit - 1);

    const { data, error, count } = await query;

    if (error) throw error;

    const totalItems = count || 0;
    const totalPages = Math.ceil(totalItems / safeLimit);

    return {
      loanApplications: data || [],
      pagination: {
        page,
        limit: safeLimit,
        totalItems,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    };
  }

  /**
   * List loan applications grouped by sales order, paginated by sales order count.
   *
   * Two queries:
   *   1. Lightweight scan of loan_applications with the active filters → extract the
   *      ordered list of distinct sales_order_ids (newest application first).
   *   2. Fetch the full loan_applications (with joins) for ONLY the sales_order_ids on
   *      the requested page.
   *
   * This keeps the network payload small (~20 sales orders × few applications) instead
   * of pulling ~500 flat rows like the previous client-side grouping did, and gives the
   * frontend an accurate `totalItems` for the pagination control.
   */
  async listGroupedBySalesOrder({ page = PAGINATION.DEFAULT_PAGE, limit = PAGINATION.DEFAULT_LIMIT, status, loan_provider_id, branch_id, search } = {}) {
    const safeLimit = Math.min(limit, 100);
    const offset = (page - 1) * safeLimit;

    // If branch_id filter, get SO IDs for this branch first
    let branchSoIds = null;
    if (branch_id) {
      const { data: branchOrders } = await supabase
        .from('sales_orders')
        .select('id')
        .eq('branch_id', branch_id);
      branchSoIds = (branchOrders || []).map(o => o.id);
      if (branchSoIds.length === 0) {
        return {
          groups: [],
          pagination: { page, limit: safeLimit, totalItems: 0, totalPages: 0, hasNextPage: false, hasPrevPage: false },
        };
      }
    }

    const buildFilters = (q) => {
      if (branchSoIds) q = q.in('sales_order_id', branchSoIds);
      if (status) {
        const statuses = status.split(',').map((s) => s.trim()).filter(Boolean);
        if (statuses.length === 1) q = q.eq('status', statuses[0]);
        else if (statuses.length > 1) q = q.in('status', statuses);
      }
      if (loan_provider_id) q = q.eq('loan_provider_id', loan_provider_id);
      return q;
    };

    // ── Step 1: Get the ordered list of unique sales_order_ids that have matching applications
    let lightQuery = supabase
      .from('loan_applications')
      .select('sales_order_id, created_at');

    lightQuery = buildFilters(lightQuery);

    if (search) {
      const { data: matchingSOs } = await supabase
        .from('sales_orders')
        .select('id')
        .ilike('order_ref', `%${search}%`);
      const soIds = (matchingSOs || []).map(so => so.id);
      if (soIds.length > 0) {
        lightQuery = lightQuery.or(`applicant_name.ilike.%${search}%,applicant_ic_number.ilike.%${search}%,sales_order_id.in.(${soIds.join(',')})`);
      } else {
        lightQuery = lightQuery.or(`applicant_name.ilike.%${search}%,applicant_ic_number.ilike.%${search}%`);
      }
    }

    lightQuery = lightQuery.order('created_at', { ascending: false });

    const { data: minimalRows, error: lightErr } = await lightQuery;
    if (lightErr) throw lightErr;

    // Build ordered unique list (preserves first-seen order = newest application date desc)
    const seen = new Set();
    const orderedSoIds = [];
    for (const row of (minimalRows || [])) {
      if (row.sales_order_id && !seen.has(row.sales_order_id)) {
        seen.add(row.sales_order_id);
        orderedSoIds.push(row.sales_order_id);
      }
    }

    const totalItems = orderedSoIds.length;
    const totalPages = Math.ceil(totalItems / safeLimit);
    const pageSoIds = orderedSoIds.slice(offset, offset + safeLimit);

    if (pageSoIds.length === 0) {
      return {
        groups: [],
        pagination: { page, limit: safeLimit, totalItems, totalPages, hasNextPage: page < totalPages, hasPrevPage: page > 1 },
      };
    }

    // ── Step 2: Fetch full loan applications for ONLY the page's SOs
    let fullQuery = supabase
      .from('loan_applications')
      .select(`
        *,
        loan_providers:loan_provider_id(id, name, code),
        sales_orders:sales_order_id(id, order_ref, branch_id, branches:branch_id(id, name, code), customers:customer_id(id, name))
      `)
      .in('sales_order_id', pageSoIds);

    fullQuery = buildFilters(fullQuery);
    fullQuery = fullQuery.order('created_at', { ascending: false });

    const { data: pageApps, error: fullErr } = await fullQuery;
    if (fullErr) throw fullErr;

    // Group on the server in the same SO order as the page slice
    const groups = pageSoIds.map((soId) => {
      const appsForSo = (pageApps || []).filter((a) => a.sales_order_id === soId);
      const salesOrder = appsForSo[0]?.sales_orders || null;
      return { salesOrder, applications: appsForSo };
    }).filter((g) => g.applications.length > 0);

    return {
      groups,
      pagination: {
        page,
        limit: safeLimit,
        totalItems,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    };
  }

  /**
   * Get loan application by ID with documents and references
   */
  async getById(id) {
    const { data, error } = await supabase
      .from('loan_applications')
      .select(`
        *,
        loan_providers:loan_provider_id(id, name, code, required_documents_config),
        sales_orders:sales_order_id(id, order_ref, branch_id, customer_id, order_type, branches:branch_id(id, name, code))
      `)
      .eq('id', id)
      .single();

    if (error || !data) {
      throw new NotFoundError('Loan application not found');
    }

    // Fetch documents
    const { data: documents, error: docsError } = await supabase
      .from('loan_application_documents')
      .select('*')
      .eq('loan_application_id', id)
      .order('created_at', { ascending: true });

    if (docsError) throw docsError;

    // Fetch references
    const { data: references, error: refsError } = await supabase
      .from('loan_application_references')
      .select('*')
      .eq('loan_application_id', id)
      .order('sort_order', { ascending: true });

    if (refsError) throw refsError;

    return {
      ...data,
      documents: documents || [],
      references: references || [],
    };
  }

  /**
   * List loan applications for a specific sales order
   */
  async listByOrder(salesOrderId) {
    const { data, error } = await supabase
      .from('loan_applications')
      .select(`
        *,
        loan_providers:loan_provider_id(id, name, code)
      `)
      .eq('sales_order_id', salesOrderId)
      .order('created_at', { ascending: false });

    if (error) throw error;

    return data || [];
  }

  /**
   * Create a new loan application (admin creates on behalf of branch)
   */
  async create({
    sales_order_id,
    loan_provider_id,
    applicant_name,
    applicant_ic_number,
    applicant_employment_type,
    applied_amount,
    applicant_office_address,
    notes,
    references,
  }, createdBy) {
    // Validate sales order exists and requires loan
    const { data: salesOrder, error: soError } = await supabase
      .from('sales_orders')
      .select('id, order_ref, requires_loan_application')
      .eq('id', sales_order_id)
      .single();

    if (soError || !salesOrder) {
      throw new NotFoundError('Sales order not found');
    }

    if (!salesOrder.requires_loan_application) {
      throw new BadRequestError('This sales order does not require a loan application');
    }

    // Validate loan provider exists and is active
    const { data: provider, error: provError } = await supabase
      .from('loan_providers')
      .select('id, name, is_active')
      .eq('id', loan_provider_id)
      .single();

    if (provError || !provider) {
      throw new NotFoundError('Loan provider not found');
    }

    if (!provider.is_active) {
      throw new BadRequestError('Loan provider is inactive');
    }

    // Validate applied amount does not exceed remaining loan amount
    const remaining = await this._getRemainingLoanAmount(sales_order_id);
    if (Number(applied_amount) > remaining) {
      throw new BadRequestError(
        `Applied amount (${applied_amount}) exceeds remaining loan amount (${remaining.toFixed(2)}) for this sales order`
      );
    }

    // Create loan application
    const { data, error } = await supabase
      .from('loan_applications')
      .insert({
        sales_order_id,
        loan_provider_id,
        applicant_name,
        applicant_ic_number,
        applicant_employment_type,
        applied_amount,
        applicant_office_address: applicant_office_address || null,
        status: LOAN_STATUSES.DRAFT,
        notes: notes || null,
        created_by: createdBy,
      })
      .select()
      .single();

    if (error) throw error;

    // Create references if provided
    if (references && references.length > 0) {
      const refRows = references.map((ref, idx) => ({
        loan_application_id: data.id,
        reference_name: ref.reference_name,
        reference_phone: ref.reference_phone,
        reference_relationship: ref.reference_relationship || null,
        sort_order: idx,
      }));

      const { error: refError } = await supabase
        .from('loan_application_references')
        .insert(refRows);

      if (refError) throw refError;
    }

    // Notify: same-branch approvers so they know sales kicked off a loan workflow.
    // We need the branch_id via the sales order — already loaded above, but re-fetch defensively.
    try {
      const { data: so } = await supabase
        .from('sales_orders')
        .select('branch_id')
        .eq('id', sales_order_id)
        .single();
      if (so?.branch_id) {
        const approvers = await notificationsService.findBranchUsersWithPermission(
          so.branch_id,
          'orders.approve_branch',
          { exclude: [createdBy] }
        );
        await notificationsService.notify({
          recipients: approvers,
          type: 'loan_status_changed',
          title: 'New Loan Application Created',
          message: `A loan application has been created for ${salesOrder.order_ref} (${applicant_name}, ${provider.name}).`,
          referenceId: data.id,
          referenceType: 'loan_application',
          actorId: createdBy,
        });
      }
    } catch (e) {
      console.error('[loanApplications.create] notify failed:', e.message);
    }

    return data;
  }

  /**
   * Update a loan application (only in draft or pending_submission status)
   */
  async update(id, {
    loan_provider_id,
    applicant_name,
    applicant_ic_number,
    applicant_employment_type,
    applied_amount,
    applicant_office_address,
    notes,
    references,
  }) {
    const application = await this._getApplicationOnly(id);

    if (![LOAN_STATUSES.DRAFT, LOAN_STATUSES.PENDING_SUBMISSION].includes(application.status)) {
      throw new BadRequestError('Loan application can only be edited in draft or pending_submission status');
    }

    const updateFields = { updated_at: new Date().toISOString() };

    if (loan_provider_id !== undefined) {
      // Validate provider
      const { data: provider, error: provError } = await supabase
        .from('loan_providers')
        .select('id, is_active')
        .eq('id', loan_provider_id)
        .single();

      if (provError || !provider) throw new NotFoundError('Loan provider not found');
      if (!provider.is_active) throw new BadRequestError('Loan provider is inactive');

      updateFields.loan_provider_id = loan_provider_id;
    }

    if (applicant_name !== undefined) updateFields.applicant_name = applicant_name;
    if (applicant_ic_number !== undefined) updateFields.applicant_ic_number = applicant_ic_number;
    if (applicant_employment_type !== undefined) updateFields.applicant_employment_type = applicant_employment_type;
    if (applied_amount !== undefined) {
      // Validate applied amount does not exceed remaining (excluding this app)
      const remaining = await this._getRemainingLoanAmount(application.sales_order_id, id);
      if (Number(applied_amount) > remaining) {
        throw new BadRequestError(
          `Applied amount (${applied_amount}) exceeds remaining loan amount (${remaining.toFixed(2)}) for this sales order`
        );
      }
      updateFields.applied_amount = applied_amount;
    }
    if (applicant_office_address !== undefined) updateFields.applicant_office_address = applicant_office_address;
    if (notes !== undefined) updateFields.notes = notes;

    const { data, error } = await supabase
      .from('loan_applications')
      .update(updateFields)
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;

    // Replace references if provided
    if (references !== undefined) {
      // Delete existing
      const { error: delError } = await supabase
        .from('loan_application_references')
        .delete()
        .eq('loan_application_id', id);

      if (delError) throw delError;

      // Insert new
      if (references.length > 0) {
        const refRows = references.map((ref, idx) => ({
          loan_application_id: id,
          reference_name: ref.reference_name,
          reference_phone: ref.reference_phone,
          reference_relationship: ref.reference_relationship || null,
          sort_order: idx,
        }));

        const { error: refError } = await supabase
          .from('loan_application_references')
          .insert(refRows);

        if (refError) throw refError;
      }
    }

    return data;
  }

  /**
   * Upload documents to a loan application
   */
  async uploadDocuments(id, files, documentTypes, uploadedBy) {
    const application = await this._getApplicationOnly(id);

    if (![LOAN_STATUSES.DRAFT, LOAN_STATUSES.PENDING_SUBMISSION].includes(application.status)) {
      throw new BadRequestError('Documents can only be uploaded in draft or pending_submission status');
    }

    const bucket = storageBuckets.loanDocuments.name;
    const uploadedDocs = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const documentType = documentTypes[i] || 'other';
      const filename = generateFilename(file);
      const filePath = `loan-applications/${id}/${filename}`;

      const { error: uploadError } = await supabase.storage
        .from(bucket)
        .upload(filePath, file.buffer, {
          contentType: file.mimetype,
          upsert: false,
        });

      if (uploadError) throw uploadError;

      const { data: { publicUrl } } = supabase.storage
        .from(bucket)
        .getPublicUrl(filePath);

      const { data: doc, error: docError } = await supabase
        .from('loan_application_documents')
        .insert({
          loan_application_id: id,
          document_type: documentType,
          file_url: publicUrl,
          file_name: file.originalname,
          uploaded_by: uploadedBy,
        })
        .select()
        .single();

      if (docError) throw docError;
      uploadedDocs.push(doc);
    }

    return uploadedDocs;
  }

  /**
   * Delete a document from a loan application
   */
  async deleteDocument(id, documentId) {
    const application = await this._getApplicationOnly(id);

    if (![LOAN_STATUSES.DRAFT, LOAN_STATUSES.PENDING_SUBMISSION].includes(application.status)) {
      throw new BadRequestError('Documents can only be deleted in draft or pending_submission status');
    }

    const { data: doc, error: fetchError } = await supabase
      .from('loan_application_documents')
      .select('*')
      .eq('id', documentId)
      .eq('loan_application_id', id)
      .single();

    if (fetchError || !doc) {
      throw new NotFoundError('Document not found');
    }

    // Delete from storage
    const bucket = storageBuckets.loanDocuments.name;
    const urlParts = doc.file_url.split(`/${bucket}/`);
    if (urlParts.length === 2) {
      await supabase.storage.from(bucket).remove([urlParts[1]]);
    }

    // Delete from database
    const { error: delError } = await supabase
      .from('loan_application_documents')
      .delete()
      .eq('id', documentId);

    if (delError) throw delError;

    return { deleted: true };
  }

  /**
   * Update reference number on a loan application (any non-terminal status)
   */
  async updateReferenceNumber(id, referenceNumber) {
    const application = await this._getApplicationOnly(id);

    if (['cancelled', 'rejected'].includes(application.status)) {
      throw new BadRequestError('Cannot update reference number on a cancelled or rejected application');
    }

    const { data, error } = await supabase
      .from('loan_applications')
      .update({
        reference_number: referenceNumber || null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    return data;
  }

  /**
   * Get documents for multiple loan applications (for ZIP download)
   */
  async getDocumentsForApplications(applicationIds, documentIds = null) {
    // If document_ids provided, resolve application IDs from them
    let appIds = applicationIds || [];

    if (documentIds && documentIds.length > 0) {
      const { data: docRows, error: docIdError } = await supabase
        .from('loan_application_documents')
        .select('loan_application_id')
        .in('id', documentIds);

      if (docIdError) throw docIdError;

      const extraAppIds = [...new Set((docRows || []).map(d => d.loan_application_id))];
      appIds = [...new Set([...appIds, ...extraAppIds])];
    }

    if (appIds.length === 0) {
      throw new BadRequestError('No application IDs resolved');
    }

    // Fetch applications with their SO and provider info
    const { data: apps, error: appsError } = await supabase
      .from('loan_applications')
      .select(`
        id, applicant_name,
        sales_orders:sales_order_id(order_ref),
        loan_providers:loan_provider_id(name)
      `)
      .in('id', appIds);

    if (appsError) throw appsError;

    // Fetch documents — filter by document_ids if provided, otherwise all docs for these apps
    let docsQuery = supabase
      .from('loan_application_documents')
      .select('*')
      .in('loan_application_id', appIds)
      .order('created_at', { ascending: true });

    if (documentIds && documentIds.length > 0) {
      docsQuery = docsQuery.in('id', documentIds);
    }

    const { data: docs, error: docsError } = await docsQuery;
    if (docsError) throw docsError;

    // Group by application
    const appMap = {};
    for (const app of (apps || [])) {
      appMap[app.id] = {
        folderName: `${app.sales_orders?.order_ref || 'Unknown'}_${app.applicant_name || 'Unknown'}`.replace(/[^a-zA-Z0-9_\-]/g, '_'),
        documents: [],
      };
    }

    for (const doc of (docs || [])) {
      if (appMap[doc.loan_application_id]) {
        appMap[doc.loan_application_id].documents.push(doc);
      }
    }

    return appMap;
  }

  /**
   * Download a file from storage by URL
   */
  async downloadFileFromStorage(fileUrl) {
    const bucket = storageBuckets.loanDocuments.name;
    const urlParts = fileUrl.split(`/${bucket}/`);
    if (urlParts.length !== 2) {
      throw new BadRequestError('Invalid file URL');
    }

    const storagePath = urlParts[1];
    const { data, error } = await supabase.storage
      .from(bucket)
      .download(storagePath);

    if (error) throw error;

    return data; // Blob
  }

  /**
   * Mark loan application as submitted to provider
   */
  async submit(id, notes, submittedBy) {
    const application = await this._getApplicationOnly(id);

    // Validate transition: must be in pending_submission status
    if (application.status !== LOAN_STATUSES.PENDING_SUBMISSION) {
      throw new BadRequestError(`Cannot submit application in ${application.status} status. Must be in pending_submission`);
    }

    // Validate all required documents are uploaded
    await this._validateRequiredDocuments(application);

    const { data, error } = await supabase
      .from('loan_applications')
      .update({
        status: LOAN_STATUSES.SUBMITTED,
        submitted_at: new Date().toISOString(),
        notes: notes || application.notes,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;

    return data;
  }

  /**
   * Branch submit: draft → pending_submission
   */
  async branchSubmit(id, notes, submittedBy) {
    const application = await this._getApplicationOnly(id);

    if (application.status !== LOAN_STATUSES.DRAFT) {
      throw new BadRequestError(`Cannot submit application in ${application.status} status. Must be in draft`);
    }

    // Validate all required documents are uploaded
    await this._validateRequiredDocuments(application);

    const { data, error } = await supabase
      .from('loan_applications')
      .update({
        status: LOAN_STATUSES.PENDING_SUBMISSION,
        notes: notes || application.notes,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;

    // Notify: HQ loan managers — the application is now in their queue to push to the provider
    try {
      const hqUsers = await notificationsService.findAdminUsersWithPermission('loan_applications.manage');
      await notificationsService.notify({
        recipients: hqUsers,
        type: 'loan_status_changed',
        title: 'Loan Application Ready for HQ Submission',
        message: `A loan application for ${application.applicant_name} is ready to be submitted to the provider.`,
        referenceId: id,
        referenceType: 'loan_application',
        actorId: submittedBy,
      });
    } catch (e) {
      console.error('[loanApplications.branchSubmit] notify failed:', e.message);
    }

    return data;
  }

  /**
   * Branch cancel: draft or pending_submission → cancelled
   */
  async branchCancel(id, cancelledBy) {
    const application = await this._getApplicationOnly(id);

    if (![LOAN_STATUSES.DRAFT, LOAN_STATUSES.PENDING_SUBMISSION].includes(application.status)) {
      throw new BadRequestError(`Cannot cancel application in ${application.status} status`);
    }

    const { data, error } = await supabase
      .from('loan_applications')
      .update({
        status: LOAN_STATUSES.CANCELLED,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;

    // Notify: HQ loan managers + branch approvers of the linked SO
    try {
      const { data: so } = await supabase
        .from('sales_orders')
        .select('branch_id, order_ref')
        .eq('id', application.sales_order_id)
        .single();
      const hqUsers = await notificationsService.findAdminUsersWithPermission('loan_applications.manage');
      const approvers = so?.branch_id
        ? await notificationsService.findBranchUsersWithPermission(so.branch_id, 'orders.approve_branch', { exclude: [cancelledBy] })
        : [];
      const recipients = [...new Set([application.created_by, ...hqUsers, ...approvers])];
      await notificationsService.notify({
        recipients,
        type: 'loan_status_changed',
        title: 'Loan Application Cancelled',
        message: `Loan application for ${application.applicant_name}${so?.order_ref ? ` (${so.order_ref})` : ''} has been cancelled by branch.`,
        referenceId: id,
        referenceType: 'loan_application',
        actorId: cancelledBy,
      });
    } catch (e) {
      console.error('[loanApplications.branchCancel] notify failed:', e.message);
    }

    return data;
  }

  /**
   * Update loan application status (approved/rejected/disbursed/cancelled)
   */
  async updateStatus(id, { status, reference_number, rejection_reason, notes }) {
    const application = await this._getApplicationOnly(id);

    // Validate transition
    this._validateTransition(application.status, status);

    // Require rejection_reason for rejected
    if (status === LOAN_STATUSES.REJECTED && !rejection_reason) {
      throw new BadRequestError('Rejection reason is required when rejecting a loan application');
    }

    const now = new Date().toISOString();
    const updateFields = {
      status,
      updated_at: now,
    };

    if (reference_number !== undefined) updateFields.reference_number = reference_number;
    if (rejection_reason !== undefined) updateFields.rejection_reason = rejection_reason;
    if (notes !== undefined) updateFields.notes = notes;

    // Set timestamps when entering a status, clear when moving backwards
    const statusOrder = ['draft', 'pending_submission', 'submitted', 'pending_approval', 'approved', 'disbursed'];
    const newIdx = statusOrder.indexOf(status);

    // submitted_at: set when reaching 'submitted' or beyond, clear when before
    if (newIdx >= 2) { // submitted or later
      if (!application.submitted_at) updateFields.submitted_at = now;
    } else {
      updateFields.submitted_at = null;
    }

    // approved_at: set when reaching 'approved' or beyond, clear when before
    if (newIdx >= 4) { // approved or later
      if (!application.approved_at) updateFields.approved_at = now;
    } else {
      updateFields.approved_at = null;
    }

    // disbursed_at: set when reaching 'disbursed', clear when before
    if (newIdx >= 5) { // disbursed
      if (!application.disbursed_at) updateFields.disbursed_at = now;
    } else {
      updateFields.disbursed_at = null;
    }

    // For rejected/cancelled — keep existing timestamps, don't clear
    if (status === LOAN_STATUSES.REJECTED || status === LOAN_STATUSES.CANCELLED) {
      delete updateFields.submitted_at;
      delete updateFields.approved_at;
      delete updateFields.disbursed_at;
    }

    const { data, error } = await supabase
      .from('loan_applications')
      .update(updateFields)
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;

    return data;
  }

  // ---- Internal helpers ----

  /**
   * Compute remaining loan amount for a sales order, excluding a specific application (for edit mode)
   */
  async _getRemainingLoanAmount(salesOrderId, excludeAppId = null) {
    // Get SO with items to compute total loan needed
    const { data: so, error: soError } = await supabase
      .from('sales_orders')
      .select('*, sales_order_items:sales_order_items(*)')
      .eq('id', salesOrderId)
      .single();

    if (soError || !so) throw new NotFoundError('Sales order not found');

    const itemsTotal = (so.sales_order_items || []).reduce((sum, item) => {
      const price = Number(item.unit_price) || 0;
      const qty = Number(item.quantity) || 0;
      const hqDiscount = Number(item.hq_mandated_discount_amount) || 0;
      return sum + (price * qty) - (hqDiscount * qty);
    }, 0);

    const discountVoucher = Number(so.discount_voucher_amount) || 0;
    const depositAmount = Number(so.customer_deposit_amount) || 0;
    const depositDeduction = so.deposit_handling === 'deduct_from_loan' ? depositAmount : 0;
    const totalLoanNeeded = Math.max(0, itemsTotal - discountVoucher - depositDeduction);

    // Sum existing active applications (exclude cancelled/rejected, exclude the app being edited)
    let query = supabase
      .from('loan_applications')
      .select('applied_amount')
      .eq('sales_order_id', salesOrderId)
      .not('status', 'in', '("cancelled","rejected")');

    if (excludeAppId) {
      query = query.neq('id', excludeAppId);
    }

    const { data: apps, error: appsError } = await query;
    if (appsError) throw appsError;

    const alreadyApplied = (apps || []).reduce((sum, a) => sum + Number(a.applied_amount || 0), 0);

    return Number(Math.max(0, totalLoanNeeded - alreadyApplied).toFixed(2));
  }

  async _getApplicationOnly(id) {
    const { data, error } = await supabase
      .from('loan_applications')
      .select('*')
      .eq('id', id)
      .single();

    if (error || !data) {
      throw new NotFoundError('Loan application not found');
    }

    return data;
  }

  _validateTransition(currentStatus, newStatus) {
    const validNextStatuses = LOAN_STATUS_TRANSITIONS[currentStatus];

    if (!validNextStatuses) {
      throw new BadRequestError(`No transitions defined from status: ${currentStatus}`);
    }

    if (!validNextStatuses.includes(newStatus)) {
      throw new BadRequestError(
        `Invalid status transition from ${currentStatus} to ${newStatus}. Valid transitions: ${validNextStatuses.join(', ') || 'none'}`
      );
    }
  }

  /**
   * Validate that all required documents are uploaded based on provider config and employment type
   */
  async _validateRequiredDocuments(application) {
    // Get provider's required_documents_config
    const { data: provider, error: providerError } = await supabase
      .from('loan_providers')
      .select('required_documents_config')
      .eq('id', application.loan_provider_id)
      .single();

    if (providerError || !provider) return; // Skip validation if provider not found

    const config = provider.required_documents_config;
    if (!config) return;

    const employmentType = application.applicant_employment_type;
    const typeConfig = config[employmentType] || {};
    const requiredDocs = typeConfig.documents || [];

    // Validate required documents
    if (requiredDocs.length > 0) {
      const { data: uploadedDocs, error: docsError } = await supabase
        .from('loan_application_documents')
        .select('document_type')
        .eq('loan_application_id', application.id);

      if (docsError) throw docsError;

      const uploadedTypes = new Set((uploadedDocs || []).map(d => d.document_type));
      const missingDocs = requiredDocs.filter(docType => !uploadedTypes.has(docType));

      if (missingDocs.length > 0) {
        throw new BadRequestError(
          `Missing required documents: ${missingDocs.join(', ')}. All required documents must be uploaded before submitting to provider.`
        );
      }
    }

    // Validate required references
    const requiredRefs = typeConfig.required_references || 0;
    if (requiredRefs > 0) {
      const { data: refs, error: refsError } = await supabase
        .from('loan_application_references')
        .select('id')
        .eq('loan_application_id', application.id);

      if (refsError) throw refsError;

      const refCount = (refs || []).length;
      if (refCount < requiredRefs) {
        throw new BadRequestError(
          `${requiredRefs} reference contact(s) required, but only ${refCount} provided.`
        );
      }
    }
  }
}

module.exports = new LoanApplicationsService();
