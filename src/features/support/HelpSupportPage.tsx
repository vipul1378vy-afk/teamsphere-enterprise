import { LifeBuoy, Mail } from 'lucide-react';

const faqs = [
  {
    question: 'What is TeamSphere for?',
    answer:
      'TeamSphere helps a workspace organize employees, departments, teams, projects, environments, and project access approvals in one place.',
  },
  {
    question: 'How do I sign in to my workspace?',
    answer:
      'Use the work email and password provided by your workspace administrator. If the sign-in form asks for a workspace slug, enter the slug your administrator shared with you.',
  },
  {
    question: 'How do projects and project access work?',
    answer:
      'Projects represent the work an organization manages. Employees only see projects they are assigned to; an access request or project assignment must be approved before it grants access.',
  },
  {
    question: 'How can an employee request project access?',
    answer:
      'Open Access requests, choose an available project and its mapped environment, then provide a clear business justification. The request stays pending until an authorized Super Admin reviews it.',
  },
  {
    question: 'How can an HR Admin request a project assignment?',
    answer:
      'Open Project requests, select an active employee and a project they are not already assigned to, add the business reason, and send the request to a Super Admin for approval.',
  },
  {
    question: 'Who can approve requests?',
    answer:
      'Super Admins review pending access and project assignment requests from Approvals. Other roles can submit or track requests according to their permissions, but do not see the approval controls.',
  },
  {
    question: 'What are environments, and how do I open one?',
    answer:
      'Environments are destinations such as Development, Staging, or Production that an administrator maps to a project. Employees can open My environments to see the environments available through their project memberships and follow the configured URL.',
  },
  {
    question: 'How do roles and permissions affect what I can do?',
    answer:
      'Your assigned role controls which pages and actions are available. If a button or page is missing, ask a workspace administrator to review your role and project assignment.',
  },
  {
    question: 'What happens when an employee is deactivated?',
    answer:
      'A deactivated employee cannot use their account to access the workspace. A Super Admin can reactivate the account; a Manager can submit a reactivation request if that workflow is enabled for the workspace.',
  },
  {
    question: 'Where can I find updates or change my appearance?',
    answer:
      'Open Notifications to review updates for your account. Use Settings to view your account and permissions or switch between the dark and light themes.',
  },
];

export function HelpSupportPage() {
  return (
    <div className="feature-page help-page">
      <section className="panel help-intro">
        <div className="help-icon">
          <LifeBuoy size={20} />
        </div>
        <div>
          <h2>TeamSphere guide</h2>
          <p>Quick answers for using your workspace and its access workflows.</p>
        </div>
      </section>

      <section className="panel help-faq" aria-labelledby="help-faq-title">
        <div className="panel-head">
          <div>
            <h3 id="help-faq-title">Frequently asked questions</h3>
            <p>10 answers to help you get started and use TeamSphere.</p>
          </div>
        </div>
        <div className="help-faq-list">
          {faqs.map(({ question, answer }, index) => (
            <details className="help-faq-item" key={question} open={index === 0}>
              <summary>
                <span className="help-faq-number">{String(index + 1).padStart(2, '0')}</span>
                <span>{question}</span>
              </summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="panel help-contact">
        <div>
          <h3>Still need help?</h3>
          <p>If these answers don’t resolve your question, email Vipul Yadav.</p>
        </div>
        <a className="button primary" href="mailto:vipul1378.vy@gmail.com">
          <Mail size={15} />
          vipul1378.vy@gmail.com
        </a>
      </section>
    </div>
  );
}
