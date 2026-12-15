import { ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './auth/AuthContext';
import Layout from './components/Layout';
import { Loading } from './components/ui';
import ChangePassword from './pages/ChangePassword';
import Dashboard from './pages/Dashboard';
import Departments from './pages/Departments';
import Designations from './pages/Designations';
import EmployeeDetail from './pages/EmployeeDetail';
import EmployeeForm from './pages/EmployeeForm';
import Employees from './pages/Employees';
import Login from './pages/Login';
import Organisation from './pages/Organisation';
import Probation from './pages/Probation';
import Recruitment from './pages/Recruitment';
import Roles from './pages/Roles';
import Separations from './pages/Separations';
import Training from './pages/Training';
import LeaveAttendance from './pages/LeaveAttendance';
import Movements from './pages/Movements';
import Users from './pages/Users';

function Protected({ children, perm, anyOf }: { children: ReactNode; perm?: string; anyOf?: string[] }) {
  const { status, user, can } = useAuth();
  const loc = useLocation();
  if (status === 'loading') return <Loading />;
  if (status === 'anonymous' || !user) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />;
  if (user.mustChangePassword) return <Navigate to="/change-password" replace />;
  if ((perm && !can(perm)) || (anyOf && !anyOf.some((p) => can(p)))) return <div className="card card-pad"><h2>Access denied</h2><p className="muted">Your role does not include access to this page.</p></div>;
  return <>{children}</>;
}

function ChangePasswordRoute() {
  const { status } = useAuth();
  if (status === 'loading') return <Loading />;
  if (status === 'anonymous') return <Navigate to="/login" replace />;
  return <ChangePassword />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/change-password" element={<ChangePasswordRoute />} />
      <Route element={<Protected><Layout /></Protected>}>
        <Route index element={<Dashboard />} />
        <Route path="employees" element={<Protected perm="employee:read"><Employees /></Protected>} />
        <Route path="employees/new" element={<Protected perm="employee:create"><EmployeeForm /></Protected>} />
        <Route path="employees/:id" element={<Protected perm="employee:read"><EmployeeDetail /></Protected>} />
        <Route path="employees/:id/edit" element={<Protected perm="employee:update"><EmployeeForm /></Protected>} />
        <Route path="departments" element={<Protected perm="department:read"><Departments /></Protected>} />
        <Route path="designations" element={<Protected perm="designation:read"><Designations /></Protected>} />
        <Route path="recruitment" element={<Protected perm="recruitment:read"><Recruitment /></Protected>} />
        <Route path="probation" element={<Protected perm="probation:read"><Probation /></Protected>} />
        <Route path="training" element={<Protected perm="training:read"><Training /></Protected>} />
        <Route path="leave-attendance" element={<Protected anyOf={['leave:read', 'attendance:read']}><LeaveAttendance /></Protected>} />
        <Route path="movements" element={<Protected perm="movement:read"><Movements /></Protected>} />
        <Route path="separations" element={<Protected anyOf={['separation:read', 'separation:submit']}><Separations /></Protected>} />
        <Route path="organisation" element={<Protected perm="org:read"><Organisation /></Protected>} />
        <Route path="users" element={<Protected perm="user:read"><Users /></Protected>} />
        <Route path="roles" element={<Protected perm="role:read"><Roles /></Protected>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
