import React, { useEffect, useState, useCallback } from 'react';
import {
  Users,
  Home,
  Clipboard,
  FileText,
  Folder,
  Shield,
  Clock,
  Calendar,
  MessageCircle,
  Star,
  Download,
  LogOut,
  UserPlus,
} from 'lucide-react';
import { useLanguage } from '../lib/i18n';
import { authFetch } from '../lib/firebase';

const useToast = () => ({ toast: (_args: any) => {} });
const useLoggedInUser = () => {
  const [state, setState] = useState<{ user: any; loading: boolean }>({ user: null, loading: true });
  useEffect(() => {
    (async () => {
      try {
        const res = await authFetch('/api/auth/me');
        if (res.ok) {
          const data = await res.json();
          setState({ user: data.profile || data.user || null, loading: false });
        } else {
          setState({ user: null, loading: false });
        }
      } catch {
        setState({ user: null, loading: false });
      }
    })();
  }, []);
  return state;
};
const fetchWithAuth = authFetch;

interface Order {
  id: string;
  referenceId: string;
  service: string;
  status: 'Pending' | 'In Progress' | 'Review' | 'Completed' | 'Cancelled';
  priceInr: number;
  createdAt: string;
  deliveryDate?: string;
  revisionRequests?: number;
}

interface Project {
  id: string;
  title: string;
  category: string;
  status: 'Pending' | 'In Progress' | 'Review' | 'Completed' | 'Cancelled';
  progress: number;
  milestone?: string;
  deadline?: string;
  screenshots?: string[];
}

interface Notification {
  id: string;
  type: 'order_update' | 'milestone' | 'review' | 'message';
  title: string;
  message: string;
  read: boolean;
  createdAt: string;
}

const CustomerDashboardPage: React.FC = () => {
  const { t } = useLanguage();
  const { user, loading } = useLoggedInUser();
  const { toast } = useToast();

  const [orderTab, setOrderTab] = useState<'orders' | 'projects' | 'profile'>('orders');
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  // Orders state
  const [orders, setOrders] = useState<Order[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [createOrderError, setCreateOrderError] = useState<string | null>(null);

  // Projects state
  const [projects, setProjects] = useState<Project[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(true);

  // Form states
  const [newOrderService, setNewOrderService] = useState('');
  const [newOrderPrice, setNewOrderPrice] = useState(0);
  const [newProjectTitle, setNewProjectTitle] = useState('');
  const [newProjectCategory, setNewProjectCategory] = useState('');
  const [revisionMessage, setRevisionMessage] = useState('');

  const fetchOrders = useCallback(async () => {
    setLoadingOrders(true);
    try {
      const res = await fetchWithAuth('/api/orders');
      if (!res.ok) throw new Error('Unable to load orders');
      const data = await res.json();
      setOrders(data.orders || []);
    } catch (err) {
      setCreateOrderError('Unable to load orders. Please try again.');
      toast({ title: 'Error', description: err instanceof Error ? err.message : 'Unable to load orders', variant: 'destructive' });
    } finally {
      setLoadingOrders(false);
    }
  }, [toast]);

  const fetchProjects = useCallback(async () => {
    setLoadingProjects(true);
    try {
      const res = await fetchWithAuth('/api/projects');
      if (!res.ok) throw new Error('Unable to load projects');
      const data = await res.json();
      setProjects(data.projects || []);
    } catch (err) {
      toast({ title: 'Error', description: err instanceof Error ? err.message : 'Unable to load projects', variant: 'destructive' });
    } finally {
      setLoadingProjects(false);
    }
  }, [toast]);

  const fetchNotifications = useCallback(async () => {
    try {
      const res = await fetchWithAuth('/api/notifications');
      if (!res.ok) throw new Error('Unable to load notifications');
      const data = await res.json();
      setNotifications(data.notifications || []);
      setUnreadCount(data.unreadCount || 0);
    } catch (err) {
      toast({ title: 'Error', description: err instanceof Error ? err.message : 'Unable to load notifications', variant: 'destructive' });
    }
  }, [toast]);

  // Initialize data
  useEffect(() => {
    if (!loading && user) {
      fetchOrders();
      fetchProjects();
      fetchNotifications();
    }
  }, [user, loading, fetchOrders, fetchProjects, fetchNotifications]);

  const handleCreateOrder = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateOrderError(null);
    try {
      const res = await fetchWithAuth('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          service: newOrderService,
          priceInr: newOrderPrice,
        }),
      });
      if (!res.ok) throw new Error('Order creation failed');
      const data = await res.json();
      setOrders([...orders, data.order]);
      setNewOrderService('');
      setNewOrderPrice(0);
      toast({ title: 'Success', description: 'Order created successfully' });
    } catch (err) {
      setCreateOrderError('Failed to create order. Please try again.');
      toast({ title: 'Error', description: err instanceof Error ? err.message : 'Order creation failed', variant: 'destructive' });
    }
  }, [toast, orders]);

  const handleRevisionRequest = useCallback(async (orderId: string) => {
    try {
      const res = await fetchWithAuth(`/api/orders/${orderId}/revision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: revisionMessage }),
      });
      if (!res.ok) throw new Error('Revision request failed');
      const data = await res.json();
      setOrders(orders.map((o) => o.id === orderId ? data.updatedOrder : o));
      setRevisionMessage('');
      toast({ title: 'Success', description: 'Revision request submitted' });
    } catch (err) {
      toast({ title: 'Error', description: err instanceof Error ? err.message : 'Revision request failed', variant: 'destructive' });
    }
  }, [orders, revisionMessage]);

  const handleMarkRead = useCallback((notifId: string) => {
    setNotifications(notifications.map((n) => n.id === notifId ? { ...n, read: true } : n));
    setUnreadCount(prev => Math.max(0, prev - 1));
  }, [notifications, setUnreadCount]);

  return (
    <div className="min-h-screen bg-[#F7F9FC]">
      <nav className="bg-white border-b border-[#CBD5E1]/30 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16">
            <div className="flex items-center gap-3">
              <Home className="w-6 h-6 text-[#0F766E]" aria-hidden="true" />
              <span className="font-display font-semibold text-[#0F172A]">IdeaBridge</span>
            </div>
            <div className="flex items-center gap-4">
              {loading ? (
                <div className="h-8 w-8 rounded-full bg-gray-200 animate-pulse" aria-hidden="true" />
              ) : user?.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt={user.fullName}
                  className="h-8 w-8 rounded-full object-cover border border-white"
                />
              ) : (
                <div className="h-8 w-8 rounded-full bg-[#0F766E] text-white flex items-center justify-center font-semibold">
                  {user?.fullName?.slice(0, 2).toUpperCase() || 'U'}
                </div>
              )}
              <span className="text-sm text-[#667082]">Hello, {user?.fullName || 'Customer'}</span>
              <button
                type="button"
                onClick={() => setOrderTab('profile')}
                className="text-sm text-[#0F766E] hover:underline cursor-pointer"
              >
                Profile
              </button>
              <button
                type="button"
                onClick={() => { window.location.href = '/api/auth/linkedin/logout'; }}
                className="text-xs text-[#667082] hover:text-red-600 cursor-pointer"
              >
                Logout
              </button>
            </div>
          </div>
        </div>
      </nav>

      <div className="p-4 sm:p-6 lg:p-8">
        {/* Notification bell with unread count */}
        <div className="flex items-center gap-2 mb-6">
          <button
            type="button"
            onClick={() => setOrderTab('orders')}
            className="text-sm text-[#0F172A] hover:text-[#0F766E] transition-colors cursor-pointer"
          >
            <MessageCircle className="w-5 h-5" aria-hidden="true" />
            {'Notifications'}
          </button>
          <span className="absolute -top-1 -right-1 bg-[#0F766E] text-white text-xs rounded-pile w-5 h-5 flex items-center justify-center hidden sm:block">
            {unreadCount > 0 ? unreadCount : ''}
          </span>
        </div>

        {/* Tabs */}
        <div className="bg-white rounded-xl border border-[#CBD5E1]/30 mb-8 shadow-sm">
          <div className="flex border-b border-[#CBD5E1]/20">
            <button
              type="button"
              onClick={() => setOrderTab('orders')}
              className={`py-3 px-4 text-sm font-medium transition-colors ${
                orderTab === 'orders'
                  ? 'text-[#0F766E] border-b-2 border-[#0F766E]'
                  : 'text-[#334155] border-b-2 transparent'
              }`}
            >
              {'Orders'}
              {orderTab === 'orders' && <span className="ml-2 inline-block text-xs font-medium bg-[#0F766E] text-white rounded-full w-2 h-2"></span>}
            </button>
            <button
              type="button"
              onClick={() => setOrderTab('projects')}
              className={`py-3 px-4 text-sm font-medium transition-colors ${
                orderTab === 'projects'
                  ? 'text-[#0F766E] border-b-2 border-[#0F766E]'
                  : 'text-[#334155] border-b-2 transparent'
              }`}
            >
              {'Projects'}
              {orderTab === 'projects' && <span className="ml-2 inline-block text-xs font-medium bg-[#0F766E] text-white rounded-full w-2 h-2"></span>}
            </button>
            <button
              type="button"
              onClick={() => setOrderTab('profile')}
              className={`py-3 px-4 text-sm font-medium transition-colors ${
                orderTab === 'profile'
                  ? 'text-[#0F766E] border-b-2 border-[#0F766E]'
                  : 'text-[#334155] border-b-2 transparent'
              }`}
            >
              {'Profile'}
            </button>
          </div>
        </div>

        {/* Orders Tab */}
        {orderTab === 'orders' && (
          <div className="space-y-6">
            {/* Create New Order */}
            <div className="bg-white rounded-2xl border border-[#CBD5E1]/30 p-6 sm:p-8 mb-8 shadow-sm">
              <h2 className="font-display text-xl font-semibold text-[#0F172A] mb-4">{'Create New Order'}</h2>
              
              {createOrderError && (
                <div className="bg-red-50 border border-red-200 text-red-900 rounded-lg p-4 mb-4">
                  {createOrderError}
                </div>
              )}

              <form onSubmit={handleCreateOrder} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-[#334155] mb-2">
                    {'Service Type'}
                  </label>
                  <select
                    value={newOrderService}
                    onChange={(e) => setNewOrderService(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1]/40 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                  >
                    <option value="Website Development">{'Website Development'}</option>
                    <option value="Portfolio Website">{'Portfolio Website'}</option>
                    <option value="PPT Presentation">{'Presentation'}</option>
                    <option value="Document Writing">{'Document Writing'}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-[#334155] mb-2">
                    {'Price (INR)'}
                  </label>
                  <input
                    type="number"
                    value={newOrderPrice}
                    onChange={(e) => setNewOrderPrice(Number(e.target.value) || 0)}
                    placeholder="0"
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1]/40 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                    min="0"
                  />
                  <p className="text-xs text-[#667082] mt-1">{'Indian Rupees'}</p>
                </div>

                <button
                  type="submit"
                  className="w-full py-3 rounded-lg bg-[#0F766E] text-white font-medium hover:bg-[#115E59] transition-colors"
                >
                  {'Create Order'}
                </button>
              </form>
            </div>

            {/* Orders List */}
            <div className="bg-white rounded-2xl border border-[#CBD5E1]/30 p-6 sm:p-8 overflow-x-auto">
              <h2 className="font-display text-xl font-semibold text-[#0F172A] mb-4">{'Your Orders'}</h2>
              
              {loadingOrders ? (
                <div className="h-20 w-full rounded-2xl bg-gray-200 animate-pulse" />
              ) : orders.length === 0 ? (
                <p className="text-[#667082] text-sm">
                  {'No orders yet.'}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-tablet">
                    <thead>
                      <tr className="border-b border-[#DCE3EE] text-sm text-[#667082]">
                        <th className="p-4">{'Reference ID'}</th>
                        <th className="p-4">{'Service'}</th>
                        <th className="p-4">{'Status'}</th>
                        <th className="p-4 text-right">{'Price'}</th>
                        <th className="p-4">{'Date'}</th>
                        <th className="p-4 text-right">{'Actions'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {orders.map((order) => (
                        <tr key={order.id} className="border-b border-[#DCE3EE] hover:bg-[#EEF3F8] transition-colors">
                          <td className="p-4 font-medium">{order.referenceId}</td>
                          <td className="p-4">{order.service}</td>
                          <td className="p-4">
                            <span
                              className={`px-2 py-1 rounded text-xs font-medium ${
                                order.status === 'Pending'
                                  ? 'bg-red-100 text-red-800'
                                : order.status === 'In Progress'
                                  ? 'bg-yellow-100 text-brown-800'
                                : order.status === 'Review'
                                  ? 'bg-blue-100 text-blue-800'
                                : order.status === 'Completed'
                                  ? 'bg-green-100 text-green-800'
                                : 'bg-gray-100 text-gray-800'
                              }`}
                            >
                              {order.status}
                            </span>
                          </td>
                          <td className="p-4 text-right font-medium text-[#0F172A]">
                            {order.priceInr} ₹
                          </td>
                          <td className="p-4 text-sm text-[#667082)">
                            {new Date(order.createdAt).toLocaleDateString()}
                          </td>
                          <td className="p-4 text-right">
                            {order.status !== 'Completed' && (
                              <button
                                type="button"
                                onClick={() => setRevisionMessage('')}
                                onMouseDown={() => handleRevisionRequest(order.id)}
                                className="text-xs text-[#0F766E] hover:underline cursor-pointer"
                              >
                                {'Request Revision'}
                              </button>
                            )}
                            {order.status === 'Completed' && (
                              <button
                                type="button"
                                className="text-xs text-[#0F766E] hover:underline cursor-pointer"
                              >
                                {'Download Invoice'}
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Projects Tab */}
        {orderTab === 'projects' && (
          <div className="space-y-6">
            {/* Create New Project */}
            <div className="bg-white rounded-2xl border border-[#CBD5E1]/30 p-6 sm:p-8 mb-8 shadow-sm">
              <h2 className="font-display text-xl font-semibold text-[#0F172A] mb-4">{'Create New Project'}</h2>
              
              <form className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-[#334155] mb-2">
                    {'Project Title'}
                  </label>
                  <input
                    type="text"
                    value={newProjectTitle}
                    onChange={(e) => setNewProjectTitle(e.target.value)}
                    placeholder="Project title"
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1]/40 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-[#334155] mb-2">
                    {'Project Category'}
                  </label>
                  <select
                    value={newProjectCategory}
                    onChange={(e) => setNewProjectCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1]/40 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                  >
                    <option value="Web Application">{'Web Application'}</option>
                    <option value="Portfolio Website">{'Portfolio Website'}</option>
                    <option value="Full-Stack Platform">{'Full-Stack Platform'}</option>
                    <option value="UI/UX Prototype">{'UI/UX Prototype'}</option>
                  </select>
                </div>

                <button
                  type="button"
                  className="w-full py-3 rounded-lg bg-[#0F766E] text-white font-medium hover:bg-[#115E59] transition-colors"
                >
                  {'Create Project'}
                </button>
              </form>
            </div>

            {/* Projects List */}
            <div className="bg-white rounded-2xl border border-[#CBD5E1]/30 p-6 sm:p-8 overflow-x-auto">
              <h2 className="font-display text-xl font-semibold text-[#0F172A] mb-4">{'Your Projects'}</h2>
              
              {loadingProjects ? (
                <div className="h-20 w-full rounded-2xl bg-gray-200 animate-pulse" />
              ) : projects.length === 0 ? (
                <p className="text-[#667082] text-sm">
                  {'No projects yet.'}
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {projects.map((project) => (
                    <div
                      key={project.id}
                      className="bg-[#F7F9FC] rounded-xl border border-[#DCE3EE] p-4 hover:bg-white transition-colors cursor-pointer"
                    >
                      <h3 className="font-display font-medium text-[#0F172A] line-clamp-2">{project.title}</h3>
                      <p className="text-xs text-[#667082] line-clamp-1 mb-2">{project.category}</p>
                      <div className="flex items-center gap-2 text-sm text-[#334155)">
                        <span className="w-2 h-2 rounded-full bg-[#0F766E]" />
                        <span>{'In Progress'}</span>
                      </div>
                      <progress
                        value={project.progress}
                        max="100"
                        className="w-full h-2 rounded-md mt-2 bg-gray-200"
                      />
                      <p className="text-xs text-[#667082] mt-1">{project.progress}% complete</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Profile Tab */}
        {orderTab === 'profile' && (
          <div className="bg-white rounded-2xl border border-[#CBD5E1]/30 p-6 sm:p-8">
            <h2 className="font-display text-xl font-semibold text-[#0F172A] mb-6">{'Customer Profile'}</h2>
            
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
              <div>
                <p className="text-sm text-[#667082] mb-2">{'Member Since'}</p>
                <p className="font-medium text-[#0F172A]">{user?.fullName || 'Customer'}</p>
                <p className="text-xs text-[#999999]">
                  {user?.email || 'No email verified'}
                </p>
              </div>

              <div>
                <p className="text-sm text-[#667082] mb-2">{'Total Orders'}</p>
                <p className="font-medium text-[#0F172A]">{orders.length}</p>
              </div>

              <div>
                <p className="text-sm text-[#667082] mb-2">{'Total Spent'}</p>
                <p className="font-medium text-[#0F172A]">
                  {orders.reduce((sum, o) => sum + o.priceInr, 0)} ₹
                </p>
              </div>
            </div>

            {/* Account Actions */}
            <div className="pt-6 border-t border-[#DCE3EE]">
              <button
                type="button"
                className="w-full py-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm font-medium hover:bg-red-100 transition-colors"
              >
                {'Delete Account'}
              </button>
              <button
                type="button"
                className="w-full py-3 rounded-lg bg-[#0F766E] text-white text-sm font-medium hover:bg-[#115E59] transition-colors mt-4"
              >
                {'Update Profile'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default CustomerDashboardPage;