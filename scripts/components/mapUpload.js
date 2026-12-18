export function initMapUpload(document, { feedback, state, maps, upload, openMap }) {
    const dropArea = document.getElementById('dropArea');
    const fileInput = document.getElementById('fileInput');
    const mapUploadError = document.getElementById('mapUploadError');

    dropArea.addEventListener('click', () => fileInput.click());

    dropArea.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            fileInput.click();
        }
    });
    fileInput.addEventListener('change', async () => {
        const file = fileInput.files[0];
        fileInput.value = '';
        if (file) await uploadMap(file);
    });

    dropArea.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropArea.classList.add('drop-zone--over');
    });

    ['dragleave', 'dragend'].forEach(type => {
        dropArea.addEventListener(type, () => {
            dropArea.classList.remove('drop-zone--over')
        });
    });

    dropArea.addEventListener('drop', async (e) => {
        e.preventDefault();
        dropArea.classList.remove('drop-zone--over');

        if (e.dataTransfer.files.length) {
            const file = e.dataTransfer.files[0];

            await uploadMap(file);
        }
    });

    async function uploadMap(file) {
        if (dropArea.inert) return;
        dropArea.inert = true;
        const version = state.version;
        const finish = feedback.start('Uploading map…');
        try {
            await createMapFromFile(file, version);
        } finally {
            finish();
            dropArea.inert = false;
        }
    }

    async function createMapFromFile(file, version) {
        mapUploadError.textContent = '';
        let s3Data, id;
        try {
            s3Data = await upload(file);
        } catch (error) {
            mapUploadError.textContent = error.message;
            return;
        }

        try {
            id = await maps.create(s3Data);
            feedback.notify('Map created');
        } catch (error) {
            mapUploadError.textContent = 'Could not create the map. Try again.';
            console.error(error);
            return;
        }

        try {
            if (version === state.version) await openMap(id, s3Data.imageName);
        } catch (error) {
            mapUploadError.textContent = 'The map was created, but its preview could not be loaded.';
            console.error(error);
        }
    }
}
