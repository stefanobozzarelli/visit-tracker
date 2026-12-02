import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { apiService } from '../services/api';
import { openSignedLink, downloadSignedLink } from '../utils/openSignedLink';
import { VisitReport } from '../types';
import { tr } from '../i18n';
import '../styles/CrudPages.css';

export const ReportDetail: React.FC = () => {
  const { reportId, visitId } = useParams<{ reportId: string; visitId: string }>();
  const navigate = useNavigate();
  const [report, setReport] = useState<VisitReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);

  useEffect(() => {
    loadReport();
  }, [reportId]);

  const loadReport = async () => {
    try {
      setIsLoading(true);
      if (!reportId || !visitId) {
        setError(tr('ID report o ID incontro non trovato'));
        return;
      }

      // Fetch the visit with all its reports and attachments
      const visitRes = await apiService.getVisit(visitId);
      if (visitRes.success && visitRes.data) {
        const visit = visitRes.data;
        // Find the specific report
        const foundReport = visit.reports?.find((r: any) => r.id === reportId);
        if (foundReport) {
          setReport(foundReport);
          setError('');
        } else {
          setError(tr('Report non trovato nell\'incontro'));
        }
      } else {
        setError(visitRes.error || tr('Impossibile caricare l\'incontro'));
      }
      setIsLoading(false);
    } catch (err) {
      setError((err as Error).message || tr('Errore nel caricamento del report'));
      setIsLoading(false);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleFileUpload = async (files: FileList) => {
    if (!files.length || !reportId || !visitId) {
      setError(tr('Mancano le informazioni necessarie per caricare il file'));
      return;
    }

    setIsUploading(true);
    setError('');

    try {
      for (const file of Array.from(files)) {
        try {
          // Create FormData and send to backend
          const formData = new FormData();
          formData.append('file', file);

          const baseUrl = import.meta.env.VITE_API_BASE_URL || '/api';
          const uploadUrl = `${baseUrl}/visits/${visitId}/reports/${reportId}/upload`;

          console.log(`[FRONTEND] Uploading ${file.name} to backend`);

          const uploadResponse = await fetch(uploadUrl, {
            method: 'POST',
            body: formData,
            headers: {
              'Authorization': `Bearer ${localStorage.getItem('token')}`,
            },
          });

          console.log(`[FRONTEND] Upload response status: ${uploadResponse.status}`);

          if (uploadResponse.ok) {
            const result = await uploadResponse.json();
            console.log(`Successfully uploaded: ${file.name}`);
          } else {
            const errorData = await uploadResponse.json();
            setError(tr('Caricamento di {name} non riuscito: {error}', { name: file.name, error: errorData.error }));
          }
        } catch (fileErr) {
          console.error(`Error uploading ${file.name}:`, fileErr);
          setError(tr('Errore nel caricamento di {name}: {error}', { name: file.name, error: (fileErr as Error).message }));
        }
      }
      // Reload report after all uploads
      loadReport();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setIsUploading(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    handleFileUpload(e.dataTransfer.files);
  };

  if (isLoading) return <p>{tr('Caricamento...')}</p>;

  return (
    <div className="crud-page">
      <div className="page-header">
        <h1>{tr('Allegati del report')}</h1>
        <button onClick={() => navigate(-1)} className="btn-secondary">
          ← {tr('Indietro')}
        </button>
      </div>

      {error && <div className="error-message">{error}</div>}

      <div className="form-card">
        <h3>{tr('Carica file')}</h3>

        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          style={{
            padding: '2rem',
            border: '2px dashed ' + (isDragging ? '#667eea' : '#ccc'),
            borderRadius: '4px',
            backgroundColor: isDragging ? '#f0f4ff' : '#fafafa',
            textAlign: 'center',
            cursor: 'pointer',
            transition: 'all 0.3s',
          }}
        >
          <p style={{ margin: '1rem 0' }}>
            📁 {tr('Trascina qui i file o fai clic per sfogliare')}
          </p>
          <input
            type="file"
            multiple
            disabled={isUploading}
            onChange={(e) => handleFileUpload(e.target.files!)}
            style={{ cursor: 'pointer' }}
          />
          {isUploading && <p style={{ color: '#667eea' }}>{tr('Caricamento in corso...')}</p>}
        </div>

        <p style={{ marginTop: '1rem', color: '#666', fontSize: '0.9rem' }}>
          {tr('Dimensione massima del file: 50MB')}
        </p>
      </div>

      <div className="form-card">
        <h3>{tr('File caricati')}</h3>
        {report?.attachments && report.attachments.length > 0 ? (
          <ul style={{ listStyle: 'none', padding: 0 }}>
            {report.attachments.map((att) => (
              <li
                key={att.id}
                style={{
                  padding: '0.75rem',
                  marginBottom: '0.5rem',
                  backgroundColor: '#f9f9f9',
                  borderRadius: '4px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <span>
                  📄 {att.filename} ({Math.round(att.file_size / 1024)} KB)
                </span>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button
                    onClick={() => {
                      // Open in new window (preview, not download)
                      openSignedLink(() => apiService.getReportAttachmentLink(visitId!, reportId!, att.id, 'preview'));
                    }}
                    className="btn-primary"
                    style={{ padding: '0.25rem 0.75rem', fontSize: '0.8rem' }}
                  >
                    {tr('Apri')}
                  </button>
                  <button
                    onClick={() => {
                      // Signed link with "attachment" disposition: the browser downloads it
                      downloadSignedLink(() => apiService.getReportAttachmentLink(visitId!, reportId!, att.id, 'download'), att.filename);
                    }}
                    className="btn-primary"
                    style={{ padding: '0.25rem 0.75rem', fontSize: '0.8rem' }}
                  >
                    ⬇️ {tr('Scarica')}
                  </button>
                  <button
                    onClick={async () => {
                      if (!window.confirm(tr('Eliminare {name}?', { name: att.filename }))) return;
                      try {
                        const baseUrl = import.meta.env.VITE_API_BASE_URL || '/api';
                        const url = `${baseUrl}/visits/${visitId}/reports/${reportId}/attachments/${att.id}`;
                        const res = await fetch(url, {
                          method: 'DELETE',
                          headers: {
                            'Authorization': `Bearer ${localStorage.getItem('token')}`,
                          },
                        });
                        if (res.ok) {
                          loadReport();
                        } else {
                          setError(tr('Errore durante l\'eliminazione del file'));
                        }
                      } catch (err) {
                        setError((err as Error).message);
                      }
                    }}
                    className="btn-danger"
                    style={{ padding: '0.25rem 0.75rem', fontSize: '0.8rem' }}
                  >
                    {tr('Elimina')}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p>{tr('Nessun file caricato')}</p>
        )}
      </div>
    </div>
  );
};
