import React, { useState, useEffect, useMemo } from 'react';
import {
  Plus,
  Edit2,
  CheckCircle2,
  XCircle,
  Image as ImageIcon,
  AlertCircle,
  AlertTriangle,
  Search,
  Trash2,
  UtensilsCrossed,
  X
} from 'lucide-react';
import { apiRequest, getFullImageUrl } from '../api/client.js';
import { useLanguage } from '../context/LanguageContext.js';

interface MealItem {
  _id: string;
  name: { en: string; ar?: string };
  description?: { en?: string; ar?: string };
  price: number;
  currency?: string;
  needsCurrencyUpdate?: boolean;
  image: string;
  imageUrl?: string;
  isAvailable: boolean;
}

export const MealsPage: React.FC = () => {
  const [meals, setMeals] = useState<MealItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingMeal, setEditingMeal] = useState<MealItem | null>(null);

  // Search & Filter
  const [searchTerm, setSearchTerm] = useState('');
  const [availFilter, setAvailFilter] = useState<'ALL' | 'AVAILABLE' | 'UNAVAILABLE' | 'NEEDS_KD'>('ALL');

  // Form State
  const [nameEn, setNameEn] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [descEn, setDescEn] = useState('');
  const [descAr, setDescAr] = useState('');
  const [price, setPrice] = useState('');
  const [isAvailable, setIsAvailable] = useState(true);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string>('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Delete confirmation modal state
  const [deletingMeal, setDeletingMeal] = useState<MealItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  const { t, formatCurrency, getLocalizedText } = useLanguage();

  const fetchMeals = async () => {
    try {
      setLoading(true);
      const data = await apiRequest<{ success: boolean; meals: MealItem[] }>('/api/admin/meals');
      setMeals(data.meals || []);
    } catch (err) {
      console.error('Failed to fetch meals', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMeals();
  }, []);

  const handleOpenAddModal = () => {
    setEditingMeal(null);
    setNameEn('');
    setNameAr('');
    setDescEn('');
    setDescAr('');
    setPrice('');
    setIsAvailable(true);
    setImageFile(null);
    setImagePreview('');
    setFormError('');
    setIsModalOpen(true);
  };

  const isLegacyMeal = (meal: MealItem) =>
    Boolean(meal.needsCurrencyUpdate) || (meal.currency ? meal.currency.toUpperCase() !== 'KWD' : true);

  const legacyMealsCount = useMemo(
    () => meals.filter((m) => isLegacyMeal(m)).length,
    [meals]
  );

  const handleOpenEditModal = (meal: MealItem) => {
    setEditingMeal(meal);
    setNameEn(meal.name.en || '');
    setNameAr(meal.name.ar || '');
    setDescEn(meal.description?.en || '');
    setDescAr(meal.description?.ar || '');
    setPrice(isLegacyMeal(meal) ? '' : meal.price.toFixed(3));
    setIsAvailable(meal.isAvailable);
    setImageFile(null);
    setImagePreview(meal.imageUrl || getFullImageUrl(meal.image));
    setFormError('');
    setIsModalOpen(true);
  };

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setImageFile(file);
      setImagePreview(URL.createObjectURL(file));
    }
  };

  const handleToggleAvailability = async (meal: MealItem) => {
    try {
      const formData = new FormData();
      formData.append('isAvailable', String(!meal.isAvailable));

      const updated = await apiRequest<{ success: boolean; meal: MealItem }>(
        `/api/admin/meals/${meal._id}`,
        {
          method: 'PATCH',
          data: formData
        }
      );

      if (updated.success && updated.meal) {
        setMeals((prev) =>
          prev.map((m) => (m._id === meal._id ? { ...m, isAvailable: updated.meal.isAvailable } : m))
        );
      }
    } catch (err: any) {
      alert(err.message || 'Failed to update meal availability');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingMeal) return;
    setDeleteError('');
    setIsDeleting(true);
    try {
      const res = await apiRequest<{ success: boolean }>(
        `/api/admin/meals/${deletingMeal._id}`,
        { method: 'DELETE' }
      );
      if (res.success) {
        setMeals((prev) => prev.filter((m) => m._id !== deletingMeal._id));
        setDeletingMeal(null);
        setFeedbackMessage(t('meals.deleteSuccess'));
        setTimeout(() => setFeedbackMessage(null), 4000);
      }
    } catch (err: any) {
      setDeleteError(err.message || t('common.error'));
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!nameEn.trim()) {
      setFormError('English name is required');
      return;
    }
    const numPrice = parseFloat(price);
    const priceInFils = Number.isFinite(numPrice)
      ? Math.round(Number((numPrice * 1000).toFixed(6)))
      : 0;
    if (!Number.isFinite(numPrice) || numPrice <= 0 || priceInFils < 1) {
      setFormError(t('meals.invalidKdPrice'));
      return;
    }
    const normalizedPrice = (priceInFils / 1000).toFixed(3);

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('nameEn', nameEn.trim());
      formData.append('name[en]', nameEn.trim());
      if (nameAr.trim()) {
        formData.append('nameAr', nameAr.trim());
        formData.append('name[ar]', nameAr.trim());
      }
      if (descEn.trim()) {
        formData.append('descEn', descEn.trim());
        formData.append('description[en]', descEn.trim());
      }
      if (descAr.trim()) {
        formData.append('descAr', descAr.trim());
        formData.append('description[ar]', descAr.trim());
      }
      formData.append('price', normalizedPrice);
      formData.append('isAvailable', String(isAvailable));

      if (imageFile) {
        formData.append('image', imageFile);
      }

      if (editingMeal) {
        await apiRequest(`/api/admin/meals/${editingMeal._id}`, {
          method: 'PATCH',
          data: formData
        });
      } else {
        await apiRequest('/api/admin/meals', {
          method: 'POST',
          data: formData
        });
      }

      setIsModalOpen(false);
      await fetchMeals();
    } catch (err: any) {
      setFormError(err.message || 'Operation failed');
    } finally {
      setSubmitting(false);
    }
  };

  // Filtered meals
  const filteredMeals = useMemo(() => {
    return meals.filter((meal) => {
      // Availability / legacy currency filter
      if (availFilter === 'AVAILABLE' && !meal.isAvailable) return false;
      if (availFilter === 'UNAVAILABLE' && meal.isAvailable) return false;
      if (availFilter === 'NEEDS_KD' && !isLegacyMeal(meal)) return false;

      // Search term
      if (searchTerm.trim()) {
        const query = searchTerm.toLowerCase();
        const enMatch = (meal.name?.en || '').toLowerCase().includes(query);
        const arMatch = (meal.name?.ar || '').toLowerCase().includes(query);
        const descMatch =
          (meal.description?.en || '').toLowerCase().includes(query) ||
          (meal.description?.ar || '').toLowerCase().includes(query);
        return enMatch || arMatch || descMatch;
      }

      return true;
    });
  }, [meals, availFilter, searchTerm]);

  return (
    <div className="meals-page">
      {/* Header */}
      <div className="page-header">
        <div className="page-header-text">
          <h1 className="page-title">{t('meals.title')}</h1>
          <p className="page-subtitle">{t('meals.subtitle')}</p>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          onClick={handleOpenAddModal}
        >
          <Plus size={18} />
          <span>{t('meals.addMeal')}</span>
        </button>
      </div>

      {feedbackMessage && (
        <div className="alert-banner alert-success" role="status" style={{ marginBottom: '16px' }}>
          <CheckCircle2 size={18} />
          <span>{feedbackMessage}</span>
        </div>
      )}

      {/* Legacy currency alert banner */}
      {legacyMealsCount > 0 && (
        <div
          className="alert-banner alert-warning"
          role="alert"
          style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginBottom: '16px' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <AlertTriangle size={18} />
            <span>{t('meals.legacyCurrencyBanner').replace('{{count}}', String(legacyMealsCount))}</span>
          </div>
          {availFilter !== 'NEEDS_KD' && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setAvailFilter('NEEDS_KD')}
            >
              {t('meals.filterNeedsKd')} ({legacyMealsCount})
            </button>
          )}
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <div className="meals-toolbar card">
        <div className="search-input-wrapper">
          <Search size={18} className="search-icon" />
          <input
            type="text"
            className="search-input"
            placeholder={t('meals.searchPlaceholder')}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
          {searchTerm && (
            <button
              type="button"
              className="clear-search-btn"
              onClick={() => setSearchTerm('')}
            >
              <X size={16} />
            </button>
          )}
        </div>

        <div className="filter-pill-group">
          <button
            type="button"
            className={`filter-pill ${availFilter === 'ALL' ? 'active' : ''}`}
            onClick={() => setAvailFilter('ALL')}
          >
            {t('meals.filterAll')}
          </button>
          <button
            type="button"
            className={`filter-pill ${availFilter === 'AVAILABLE' ? 'active' : ''}`}
            onClick={() => setAvailFilter('AVAILABLE')}
          >
            {t('meals.filterAvailable')}
          </button>
          <button
            type="button"
            className={`filter-pill ${availFilter === 'UNAVAILABLE' ? 'active' : ''}`}
            onClick={() => setAvailFilter('UNAVAILABLE')}
          >
            {t('meals.filterUnavailable')}
          </button>
          {legacyMealsCount > 0 && (
            <button
              type="button"
              className={`filter-pill ${availFilter === 'NEEDS_KD' ? 'active' : ''}`}
              onClick={() => setAvailFilter('NEEDS_KD')}
            >
              {t('meals.filterNeedsKd')} ({legacyMealsCount})
            </button>
          )}
        </div>
      </div>

      {/* Meal Grid */}
      {loading ? (
        <div className="card loading-card">
          <div className="spinner"></div>
          <p>{t('common.loading')}</p>
        </div>
      ) : filteredMeals.length === 0 ? (
        <div className="card empty-card">
          <p className="empty-title">
            {meals.length === 0 ? t('meals.empty') : t('meals.noResults')}
          </p>
          {meals.length === 0 && (
            <button
              type="button"
              className="btn btn-primary mt-3"
              onClick={handleOpenAddModal}
            >
              <Plus size={16} />
              <span>{t('meals.addMeal')}</span>
            </button>
          )}
        </div>
      ) : (
        <div className="meals-grid">
          {filteredMeals.map((meal) => {
            const imageSrc = meal.imageUrl || getFullImageUrl(meal.image);
            const imageKey = `${meal._id}:${imageSrc}`;
            const hasValidImage = Boolean(imageSrc) && !brokenImages[imageKey];

            return (
              <div key={meal._id} className="meal-card card">
                <div className="meal-card-image-wrap">
                  {hasValidImage ? (
                    <img
                      src={imageSrc}
                      alt={getLocalizedText(meal.name)}
                      className="meal-card-img"
                      loading="lazy"
                      onError={() => {
                        setBrokenImages((prev) => ({ ...prev, [imageKey]: true }));
                      }}
                    />
                  ) : (
                    <div className="meal-card-placeholder" aria-hidden="true">
                      <div className="meal-card-placeholder-icon">
                        <UtensilsCrossed size={24} />
                      </div>
                    </div>
                  )}

                  <span
                    className={`badge meal-avail-badge ${
                      meal.isAvailable ? 'badge-status-completed' : 'badge-status-cancelled'
                    }`}
                  >
                    <span className="meal-avail-dot" aria-hidden="true" />
                    <span>{meal.isAvailable ? t('meals.available') : t('meals.unavailable')}</span>
                  </span>
                </div>

                <div className="meal-card-content">
                  <div className="meal-card-title-row">
                    <h3 className="meal-card-title">{getLocalizedText(meal.name)}</h3>
                    <span className="meal-card-price" dir="ltr">
                      {formatCurrency(meal.price, meal.currency || 'EGP')}
                    </span>
                  </div>

                  {isLegacyMeal(meal) && (
                    <div>
                      <span className="badge badge-status-preparing">
                        {t('meals.needsKdBadge')}
                      </span>
                    </div>
                  )}

                  {meal.description && getLocalizedText(meal.description) && (
                    <p className="meal-card-desc">
                      {getLocalizedText(meal.description)}
                    </p>
                  )}

                  <div className="meal-card-actions">
                    <button
                      type="button"
                      className={`meal-action-btn meal-action-edit ${
                        isLegacyMeal(meal) ? 'is-legacy' : ''
                      }`}
                      onClick={() => handleOpenEditModal(meal)}
                    >
                      <Edit2 size={15} />
                      <span>{isLegacyMeal(meal) ? t('meals.setKdPrice') : t('meals.editMeal')}</span>
                    </button>

                    <div className="meal-card-actions-row">
                      <button
                        type="button"
                        className={`meal-action-btn ${
                          meal.isAvailable ? 'meal-action-disable' : 'meal-action-enable'
                        }`}
                        onClick={() => handleToggleAvailability(meal)}
                      >
                        {meal.isAvailable ? (
                          <>
                            <XCircle size={15} />
                            <span>{t('meals.unavailable')}</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 size={15} />
                            <span>{t('meals.available')}</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        className="meal-action-btn meal-action-delete"
                        onClick={() => {
                          setDeleteError('');
                          setDeletingMeal(meal);
                        }}
                        title={t('meals.deleteMeal')}
                      >
                        <Trash2 size={15} />
                        <span>{t('meals.deleteMeal')}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Meal Modal */}
      {isModalOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-box modal-box-wide">
            <div className="modal-header">
              <h2 className="modal-title">
                {editingMeal ? t('meals.editMeal') : t('meals.addMeal')}
              </h2>
              <button
                type="button"
                className="modal-close-icon-btn"
                onClick={() => setIsModalOpen(false)}
                aria-label={t('common.close')}
              >
                <X size={20} />
              </button>
            </div>

            {formError && (
              <div className="alert-banner alert-error" role="alert">
                <AlertCircle size={18} />
                <span>{formError}</span>
              </div>
            )}

            {editingMeal && isLegacyMeal(editingMeal) && (
              <div className="alert-banner alert-warning" role="note" style={{ marginBottom: '12px' }}>
                <AlertTriangle size={18} />
                <span>
                  {t('meals.legacyPriceReference').replace(
                    '{{price}}',
                    formatCurrency(editingMeal.price, editingMeal.currency || 'EGP')
                  )}
                </span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="modal-form">
              <div className="form-grid-2">
                <div className="form-group">
                  <label htmlFor="meal-name-en">{t('meals.nameEn')} *</label>
                  <input
                    id="meal-name-en"
                    type="text"
                    value={nameEn}
                    onChange={(e) => setNameEn(e.target.value)}
                    required
                    placeholder="e.g. Angus Burger"
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="meal-name-ar">{t('meals.nameAr')}</label>
                  <input
                    id="meal-name-ar"
                    type="text"
                    value={nameAr}
                    onChange={(e) => setNameAr(e.target.value)}
                    placeholder="مثال: برغر أنغوس"
                    dir="rtl"
                  />
                </div>
              </div>

              <div className="form-grid-2">
                <div className="form-group">
                  <label htmlFor="meal-desc-en">{t('meals.descEn')}</label>
                  <textarea
                    id="meal-desc-en"
                    value={descEn}
                    onChange={(e) => setDescEn(e.target.value)}
                    rows={2}
                    placeholder="Crispy patty with lettuce..."
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="meal-desc-ar">{t('meals.descAr')}</label>
                  <textarea
                    id="meal-desc-ar"
                    value={descAr}
                    onChange={(e) => setDescAr(e.target.value)}
                    rows={2}
                    placeholder="شريحة مقرمشة مع الخس..."
                    dir="rtl"
                  />
                </div>
              </div>

              <div className="form-grid-2">
                <div className="form-group">
                  <label htmlFor="meal-price">{t('meals.price')} ({t('common.currency')}) *</label>
                  <input
                    id="meal-price"
                    type="number"
                    step="0.001"
                    min="0.001"
                    dir="ltr"
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    required
                    placeholder="1.250"
                  />
                </div>
                <div className="form-group checkbox-form-group">
                  <label className="checkbox-control">
                    <input
                      type="checkbox"
                      checked={isAvailable}
                      onChange={(e) => setIsAvailable(e.target.checked)}
                    />
                    <span>{t('meals.available')}</span>
                  </label>
                </div>
              </div>

              <div className="form-group">
                <label>{t('meals.image')}</label>
                <div className="image-upload-zone">
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleImageChange}
                    id="meal-image-input"
                    className="file-input-hidden"
                  />
                  <label htmlFor="meal-image-input" className="image-upload-label">
                    <ImageIcon size={22} />
                    <span>{t('meals.uploadImage')}</span>
                  </label>

                  {imagePreview && (
                    <div className="image-preview-box">
                      <img src={imagePreview} alt={t('meals.imagePreview')} />
                    </div>
                  )}
                </div>
              </div>

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setIsModalOpen(false)}
                  disabled={submitting}
                >
                  {t('meals.cancel')}
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={submitting}
                >
                  {submitting ? t('meals.saving') : t('meals.save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Meal Confirmation Modal */}
      {deletingMeal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-box">
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div className="modal-icon warning-icon">
                  <AlertTriangle size={22} />
                </div>
                <h2 className="modal-title">{t('meals.confirmDeleteTitle')}</h2>
              </div>
              <button
                type="button"
                className="modal-close-icon-btn"
                onClick={() => {
                  if (!isDeleting) setDeletingMeal(null);
                }}
                disabled={isDeleting}
                aria-label={t('common.close')}
              >
                <X size={20} />
              </button>
            </div>

            {deleteError && (
              <div className="alert-banner alert-error" role="alert">
                <AlertCircle size={18} />
                <span>{deleteError}</span>
              </div>
            )}

            <p className="modal-message">
              {t('meals.confirmDeleteMessage').replace('{{name}}', getLocalizedText(deletingMeal.name))}
            </p>

            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setDeletingMeal(null)}
                disabled={isDeleting}
              >
                {t('meals.cancel')}
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
              >
                {isDeleting ? t('meals.deleting') : t('meals.confirmDeleteBtn')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
