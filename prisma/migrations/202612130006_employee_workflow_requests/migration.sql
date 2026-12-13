CREATE TABLE "EmployeeWorkflowRequest" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "requesterId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "projectId" TEXT,
    "type" TEXT NOT NULL,
    "justification" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "decisionById" TEXT,
    "decisionComment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "EmployeeWorkflowRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "EmployeeWorkflowRequest_organizationId_status_createdAt_idx" ON "EmployeeWorkflowRequest"("organizationId", "status", "createdAt");
CREATE INDEX "EmployeeWorkflowRequest_requesterId_createdAt_idx" ON "EmployeeWorkflowRequest"("requesterId", "createdAt");

ALTER TABLE "EmployeeWorkflowRequest" ADD CONSTRAINT "EmployeeWorkflowRequest_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmployeeWorkflowRequest" ADD CONSTRAINT "EmployeeWorkflowRequest_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmployeeWorkflowRequest" ADD CONSTRAINT "EmployeeWorkflowRequest_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmployeeWorkflowRequest" ADD CONSTRAINT "EmployeeWorkflowRequest_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmployeeWorkflowRequest" ADD CONSTRAINT "EmployeeWorkflowRequest_decisionById_fkey" FOREIGN KEY ("decisionById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
