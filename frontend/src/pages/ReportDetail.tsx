import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { apiService } from '../services/api';
import { openSignedLink, downloadSignedLink } from '../utils/openSignedLink';
import { VisitReport } from '../types';
import { tr } from '../i18n';
import '../styles/ProjectDetail.css';
import '../styles/Visits.css';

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

  if (isLoading) return <div style={{ padding: '2rem', textAlign: 'center' }}>{tr('Caricamento...')}</div>;

  const files = report?.attachments || [];
  const accent = (c: string) => ({ '--pd-accent': c } as React.CSSProperties);

  return (
    <div className="pd-page vd-page">
      <button onClick={() => navigate(-1)} className="pd-back">
        ← {tr('Indietro')}
      </button>

      {/* Header */}
      <header className="pd-hero">
        <div className="pd-hero-main">
          <div className="pd-hero-chips">
            {report?.status && <span className={`pd-status ${report.status === 'draft' ? 'pause' : report.status === 'submitted' ? 'stop' : 'ok'}`}><i />{report.status}</span>}
            {report?.company?.name && <span className="pd-chip">{report.company.name}</span>}
            <span className="pd-chip pd-chip-soft">📎 {files.length}</span>
          </div>
          <h1 className="pd-title">{tr('Allegati del report')}</h1>
          {report?.section && <p className="pd-subtitle">{report.section}</p>}
        </div>
      </header>

      {error && <div className="vd-alert err">{error}</div>}

      {/* Upload */}
      <section className="pd-panel" style={accent('#A46F37')}>
        <div className="pd-panel-head"><h2>{tr('Carica file')}</h2></div>
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`vd-drop vd-drop-col${isDragging ? ' on' : ''}`}
        >
          <span>📁 {tr('Trascina qui i file o fai clic per sfogliare')}</span>
          <input
            type="file"
            multiple
            disabled={isUploading}
            onChange={(e) => handleFileUpload(e.target.files!)}
            style={{ cursor: 'pointer', maxWidth: '100%' }}
          />
          {isUploading && <span className="vd-link">{tr('Caricamento in corso...')}</span>}
        </div>
        <p className="vd-hint">{tr('Dimensione massima del file: 50MB')}</p>
      </section>

      {/* Files */}
      <section className="pd-panel" style={accent('#937D64')}>
        <div className="pd-panel-head"><h2>{tr('File caricati')}</h2></div>
        {files.length > 0 ? (
          <div className="pd-list">
            {files.map((att) => (
              <div key={att.id} className="pd-row pd-row-static">
                <div>
                  <strong>📄 {att.filename}</strong>
                  <small>{Math.round(att.file_size / 1024)} KB</small>
                </div>
                <div className="vd-file-actions">
                  <button
                    onClick={() => {
                      // Open in new window (preview, not download)
                      openSignedLink(() => apiService.getReportAttachmentLink(visitId!, reportId!, att.id, 'preview'));
                    }}
                    className="vd-textbtn"
                  >
                    {tr('Apri')}
                  </button>
                  <button
                    onClick={() => {
                      // Signed link with "attachment" disposition: the browser downloads it
                      downloadSignedLink(() => apiService.getReportAttachmentLink(visitId!, reportId!, att.id, 'download'), att.filename);
                    }}
                    className="pd-btn pd-btn-primary pd-btn-sm"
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
                    className="vd-textbtn danger"
                  >
                    {tr('Elimina')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="pd-empty">{tr('Nessun file caricato')}</p>
        )}
      </section>
    </div>
  );
};
