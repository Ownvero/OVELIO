import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/', name: 'Ownvero CRM', short_name: 'Ownvero CRM', description: 'Sales, customer relationships and marketing',
    start_url: '/my-work', display: 'standalone', scope: '/', background_color: '#ffffff', theme_color: '#114539',
    icons: [192, 512].map(size => ({ src: '/app-icon/' + size, type: 'image/png', sizes: size + 'x' + size })),
    shortcuts: [
      { name: 'Inbox', url: '/sales/inbox' }, { name: 'Contacts', url: '/crm' },
      { name: 'My work', url: '/my-work' },
    ],
  };
}
