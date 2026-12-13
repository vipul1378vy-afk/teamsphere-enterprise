import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PermissionGuard } from './PermissionGuard';

describe('PermissionGuard', () => {
  it('shows content when the required permission is granted', () => {
    render(
      <PermissionGuard permission="projects.view" permissions={['projects.view']}>
        <button>Projects</button>
      </PermissionGuard>,
    );
    expect(screen.getByRole('button', { name: 'Projects' })).toBeVisible();
  });
  it('uses the fallback when access is missing', () => {
    render(
      <PermissionGuard
        permission="employees.delete"
        permissions={['employees.view']}
        fallback={<span>Not allowed</span>}
      >
        <button>Delete</button>
      </PermissionGuard>,
    );
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    expect(screen.getByText('Not allowed')).toBeVisible();
  });
  it('supports organization-wide wildcard permissions', () => {
    render(
      <PermissionGuard permission="auditLogs.export" permissions={['*.*']}>
        <span>Export available</span>
      </PermissionGuard>,
    );
    expect(screen.getByText('Export available')).toBeVisible();
  });
});
