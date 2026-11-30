import React, { useState, useEffect, useMemo } from 'react';
import {
  Plus,
  Edit2,
  CheckCircle2,
  XCircle,
  Image as ImageIcon,
  AlertCircle,
  Search,
  X
} from 'lucide-react';
import { apiRequest, getFullImageUrl } from '../api/client.js';
import { useLanguage } from '../context/LanguageContext.js';

interface MealItem {
  _id: string;
  name: { en: string; ar?: string };
  description?: { en?: string; ar?: string };
  price: number;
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
  const [availFilter, setAvailFilter] = useState<'ALL' | 'AVAILABLE' | 'UNAVAILABLE'>('ALL');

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

  const handleOpenEditModal = (meal: MealItem) => {
    setEditingMeal(meal);
    setNameEn(meal.name.en || '');
    setNameAr(meal.name.ar || '');
    setDescEn(meal.description?.en || '');
    setDescAr(meal.description?.ar || '');
    setPrice(meal.price.toString());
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!nameEn.trim()) {
      setFormError('English name is required');
      return;
    }
    const numPrice = parseFloat(price);
    if (isNaN(numPrice) || numPrice <= 0) {
      setFormError('Please enter a valid positive price');
      return;
    }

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
      formData.append('price', numPrice.toString());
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
      // Availability filter
      if (availFilter === 'AVAILABLE' && !meal.isAvailable) return false;
      if (availFilter === 'UNAVAILABLE' && meal.isAvailable) return false;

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
          {filteredMeals.map((meal) => (
            <div key={meal._id} className="meal-card card">
              <div className="meal-card-image-wrap">
                <img
                  src={meal.imageUrl || getFullImageUrl(meal.image)}
                  alt={getLocalizedText(meal.name)}
                  className="meal-card-img"
                  loading="lazy"
                  onError={(e) => {
                    // Fallback to placeholder if broken image
                    (e.target as HTMLElement).style.display = 'none';
                  }}
                />
                <span
                  className={`badge meal-avail-badge ${
                    meal.isAvailable ? 'badge-status-completed' : 'badge-status-cancelled'
                  }`}
                >
                  {meal.isAvailable ? t('meals.available') : t('meals.unavailable')}
                </span>
              </div>

              <div className="meal-card-content">
                <div className="meal-card-title-row">
                  <h3 className="meal-card-title">{getLocalizedText(meal.name)}</h3>
                  <span className="meal-card-price">{formatCurrency(meal.price)}</span>
                </div>

                {meal.description && (
                  <p className="meal-card-desc">
                    {getLocalizedText(meal.description)}
                  </p>
                )}

                <div className="meal-card-actions">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleOpenEditModal(meal)}
                  >
                    <Edit2 size={15} />
                    <span>{t('meals.editMeal')}</span>
                  </button>

                  <button
                    type="button"
                    className={`btn btn-sm ${
                      meal.isAvailable ? 'btn-outline-danger' : 'btn-outline-success'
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
                </div>
              </div>
            </div>
          ))}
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
                    step="0.5"
                    min="0.5"
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    required
                    placeholder="35.00"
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
    </div>
  );
};
