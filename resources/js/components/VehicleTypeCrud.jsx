import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { Plus, Edit2, Trash2, Layers, Search, X } from 'lucide-react';

export default function VehicleTypeCrud() {
    const [vehicleTypes, setVehicleTypes] = useState([]);
    const [search, setSearch] = useState('');
    const [modalOpen, setModalOpen] = useState(false);
    const [formData, setFormData] = useState({ id: '', name: '', description: '', default_capacity: '' });
    const [loading, setLoading] = useState(false);
    const [errorMsg, setErrorMsg] = useState('');

    useEffect(() => {
        fetchVehicleTypes();
    }, []);

    const fetchVehicleTypes = async () => {
        setLoading(true);
        try {
            const res = await axios.get('/api/vehicle-types');
            setVehicleTypes(res.data || []);
        } catch (err) {
            console.error(err);
        }
        setLoading(false);
    };

    const handleOpenModal = (vt = null) => {
        setErrorMsg('');
        if (vt) {
            setFormData({
                id: vt.id,
                name: vt.name || '',
                description: vt.description || '',
                default_capacity: vt.default_capacity ?? '',
            });
        } else {
            setFormData({ id: '', name: '', description: '', default_capacity: '' });
        }
        setModalOpen(true);
    };

    const handleCloseModal = () => {
        setModalOpen(false);
        setErrorMsg('');
    };

    const handleInputChange = (e) => {
        const { name, value } = e.target;
        setFormData((prev) => ({ ...prev, [name]: value }));
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setErrorMsg('');
        const payload = {
            name: formData.name.trim(),
            description: formData.description?.trim() || null,
            default_capacity: formData.default_capacity !== '' ? Number(formData.default_capacity) : null,
        };
        try {
            if (formData.id) {
                await axios.put(`/api/vehicle-types/${formData.id}`, payload);
            } else {
                await axios.post('/api/vehicle-types', payload);
            }
            fetchVehicleTypes();
            handleCloseModal();
        } catch (err) {
            setErrorMsg(err.response?.data?.message || 'Error saving vehicle type.');
        }
    };

    const handleDelete = async (id) => {
        if (window.confirm('Are you sure you want to delete this vehicle type?')) {
            try {
                await axios.delete(`/api/vehicle-types/${id}`);
                fetchVehicleTypes();
            } catch (err) {
                alert(err.response?.data?.message || 'Error deleting vehicle type.');
            }
        }
    };

    const filtered = vehicleTypes.filter(
        (vt) =>
            vt.name.toLowerCase().includes(search.toLowerCase()) ||
            (vt.description || '').toLowerCase().includes(search.toLowerCase())
    );

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                    <h2 className="text-2xl font-bold text-slate-800">Vehicle Types</h2>
                    <p className="text-slate-500 text-sm">
                        Manage vehicle categories used across Fleet, Booking Type rate lists, Quotations &amp; Bookings.
                    </p>
                </div>
                <button
                    onClick={() => handleOpenModal()}
                    className="flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white font-medium px-4 py-2.5 rounded-lg shadow-sm transition-all text-sm w-full sm:w-auto"
                >
                    <Plus size={18} /> Add Vehicle Type
                </button>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex items-center gap-3">
                <Search className="text-slate-400" size={20} />
                <input
                    type="text"
                    placeholder="Search vehicle types..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="bg-transparent border-0 outline-none w-full text-slate-700 text-sm focus:ring-0"
                />
            </div>

            {loading ? (
                <div className="text-center py-12 text-slate-500">Loading vehicle types...</div>
            ) : filtered.length === 0 ? (
                <div className="text-center py-12 bg-white rounded-xl border border-dashed border-slate-300 text-slate-500">
                    No vehicle types found. Click <strong>Add Vehicle Type</strong> to create one.
                </div>
            ) : (
                <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                            <thead>
                                <tr className="bg-slate-50 border-b border-slate-200">
                                    <th className="p-4 text-xs font-bold uppercase tracking-wider text-slate-500">Type Name</th>
                                    <th className="p-4 text-xs font-bold uppercase tracking-wider text-slate-500">Description / Examples</th>
                                    <th className="p-4 text-xs font-bold uppercase tracking-wider text-slate-500">Default Seats</th>
                                    <th className="p-4 text-xs font-bold uppercase tracking-wider text-slate-500 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {filtered.map((vt) => (
                                    <tr key={vt.id} className="hover:bg-slate-50/50 transition-colors">
                                        <td className="p-4 text-sm">
                                            <div className="flex items-center gap-3">
                                                <div className="bg-indigo-100 text-indigo-600 p-2 rounded-lg">
                                                    <Layers size={16} />
                                                </div>
                                                <span className="font-semibold text-slate-800">{vt.name}</span>
                                            </div>
                                        </td>
                                        <td className="p-4 text-sm text-slate-600">
                                            {vt.description || <span className="text-slate-400 italic">No description</span>}
                                        </td>
                                        <td className="p-4 text-sm font-mono text-slate-700">
                                            {vt.default_capacity ? `${vt.default_capacity} seats` : <span className="text-slate-400">—</span>}
                                        </td>
                                        <td className="p-4 text-right">
                                            <div className="flex items-center justify-end gap-2">
                                                <button
                                                    onClick={() => handleOpenModal(vt)}
                                                    className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                                                    title="Edit Vehicle Type"
                                                >
                                                    <Edit2 size={16} />
                                                </button>
                                                <button
                                                    onClick={() => handleDelete(vt.id)}
                                                    className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                                                    title="Delete Vehicle Type"
                                                >
                                                    <Trash2 size={16} />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {modalOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl w-full max-w-md shadow-xl border border-slate-100 flex flex-col overflow-hidden">
                        <div className="p-5 border-b border-slate-100 flex items-center justify-between">
                            <h3 className="text-lg font-bold text-slate-800">
                                {formData.id ? 'Edit Vehicle Type' : 'Add New Vehicle Type'}
                            </h3>
                            <button onClick={handleCloseModal} className="p-1 text-slate-400 hover:bg-slate-50 rounded-lg">
                                <X size={20} />
                            </button>
                        </div>
                        <form onSubmit={handleSubmit} className="p-5 space-y-4">
                            {errorMsg && (
                                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                                    {errorMsg}
                                </div>
                            )}
                            <div>
                                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                                    Vehicle Type Name *
                                </label>
                                <input
                                    type="text"
                                    name="name"
                                    required
                                    value={formData.name}
                                    onChange={handleInputChange}
                                    placeholder="e.g. SUV, Tempo Traveller, Mini Bus"
                                    className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-sm focus:bg-white focus:border-indigo-600 outline-none"
                                />
                                {formData.id && (
                                    <p className="text-[11px] text-slate-400 mt-1">
                                        Renaming automatically updates linked Fleet, Rate Lists, Quotations &amp; Bookings.
                                    </p>
                                )}
                            </div>
                            <div>
                                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                                    Description / Examples
                                </label>
                                <input
                                    type="text"
                                    name="description"
                                    value={formData.description || ''}
                                    onChange={handleInputChange}
                                    placeholder="e.g. Innova, Ertiga etc"
                                    className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-sm focus:bg-white focus:border-indigo-600 outline-none"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                                    Default Seat Capacity (Optional)
                                </label>
                                <input
                                    type="number"
                                    min="1"
                                    name="default_capacity"
                                    value={formData.default_capacity}
                                    onChange={handleInputChange}
                                    placeholder="e.g. 7"
                                    className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-sm font-mono focus:bg-white focus:border-indigo-600 outline-none"
                                />
                            </div>
                            <div className="pt-4 flex justify-end gap-3 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={handleCloseModal}
                                    className="px-4 py-2 border border-slate-200 text-slate-600 rounded-lg hover:bg-slate-50 text-sm font-medium transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-medium rounded-lg text-sm transition-colors"
                                >
                                    {formData.id ? 'Update' : 'Save'} Vehicle Type
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}

