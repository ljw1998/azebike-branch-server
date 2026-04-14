const supabase = require('../config/database');
const { NotFoundError, ConflictError, BadRequestError } = require('../utils/errors');

class LoanProvidersService {
  _generateCode(name) {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  }

  /**
   * List all loan providers
   */
  async list({ is_active } = {}) {
    let query = supabase
      .from('loan_providers')
      .select('*');

    if (is_active !== undefined) {
      query = query.eq('is_active', is_active);
    }

    query = query.order('name', { ascending: true });

    const { data, error } = await query;

    if (error) throw error;

    return data || [];
  }

  /**
   * Get loan provider by ID
   */
  async getById(id) {
    const { data, error } = await supabase
      .from('loan_providers')
      .select('*')
      .eq('id', id)
      .single();

    if (error || !data) {
      throw new NotFoundError('Loan provider not found');
    }

    return data;
  }

  /**
   * Create loan provider
   */
  async create(providerData, createdBy) {
    const code = this._generateCode(providerData.name);

    // Check uniqueness of name and code
    const { data: existingName } = await supabase
      .from('loan_providers')
      .select('id')
      .eq('name', providerData.name)
      .maybeSingle();

    if (existingName) {
      throw new ConflictError('Loan provider name already exists');
    }

    const { data: existingCode } = await supabase
      .from('loan_providers')
      .select('id')
      .eq('code', code)
      .maybeSingle();

    if (existingCode) {
      throw new ConflictError('Loan provider code already exists (generated from name)');
    }

    const { data, error } = await supabase
      .from('loan_providers')
      .insert({
        name: providerData.name,
        code,
        required_documents_config: providerData.required_documents_config,
        created_by: createdBy,
      })
      .select()
      .single();

    if (error) throw error;

    return data;
  }

  /**
   * Update loan provider
   */
  async update(id, updateData) {
    await this.getById(id);

    const allowedFields = ['name', 'required_documents_config'];
    const filtered = {};
    for (const key of allowedFields) {
      if (updateData[key] !== undefined) {
        filtered[key] = updateData[key];
      }
    }

    if (Object.keys(filtered).length === 0) {
      throw new BadRequestError('No valid fields to update');
    }

    // Auto-regenerate code when name changes
    if (filtered.name) {
      filtered.code = this._generateCode(filtered.name);

      const { data: existingName } = await supabase
        .from('loan_providers')
        .select('id')
        .eq('name', filtered.name)
        .neq('id', id)
        .maybeSingle();

      if (existingName) {
        throw new ConflictError('Loan provider name already exists');
      }

      const { data: existingCode } = await supabase
        .from('loan_providers')
        .select('id')
        .eq('code', filtered.code)
        .neq('id', id)
        .maybeSingle();

      if (existingCode) {
        throw new ConflictError('Loan provider code already exists (generated from name)');
      }
    }

    const { data, error } = await supabase
      .from('loan_providers')
      .update(filtered)
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;

    return data;
  }

  /**
   * Delete loan provider (only if not referenced by any loan application)
   */
  async delete(id) {
    await this.getById(id);

    const { count, error: refError } = await supabase
      .from('loan_applications')
      .select('id', { count: 'exact', head: true })
      .eq('loan_provider_id', id);

    if (refError) throw refError;

    if (count > 0) {
      throw new ConflictError('Cannot delete loan provider that is referenced by loan applications. Deactivate it instead.');
    }

    const { error } = await supabase
      .from('loan_providers')
      .delete()
      .eq('id', id);

    if (error) throw error;
  }

  /**
   * Toggle loan provider active/inactive
   */
  async updateStatus(id, isActive) {
    await this.getById(id);

    const { data, error } = await supabase
      .from('loan_providers')
      .update({ is_active: isActive })
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;

    return data;
  }
}

module.exports = new LoanProvidersService();
