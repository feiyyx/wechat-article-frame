import { defineComponent } from 'vue';
import { previewDevices } from './devices';
import { previewDocument } from './preview-document';
import { usePhonePreview } from './phone-preview.store';
import './phone-preview.scss';

export default defineComponent({
  name: 'PhonePreview',
  props: {
    html: { type: String, required: true },
    title: { type: String, default: '文章标题' },
    author: { type: String, default: '文章工作台' },
    date: { type: String, default: () => new Date().toLocaleDateString('zh-CN') },
  },
  setup(props) {
    const page = usePhonePreview(props);
    return () => {
      const device = page.settings.device;
      const width = device.width + 20;
      const height = device.height + 20;
      return (
        <section class="phone-preview" aria-label="手机阅读预览">
          <div class="phone-preview-controls">
            <label>
              预览机型
              <select value={device.id} onChange={page.selectDevice}>
                {previewDevices.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <span class="preview-dimensions" aria-live="polite">
              {device.width} × {device.height}
            </span>
          </div>
          <div class="phone-preview-stage" ref={page.stage}>
            <div
              class="phone-preview-space"
              style={{
                width: `${width * page.scale.value}px`,
                height: `${height * page.scale.value}px`,
              }}
            >
              <div
                class="phone-shell"
                style={{
                  width: `${width}px`,
                  height: `${height}px`,
                  transform: `scale(${page.scale.value})`,
                }}
              >
                <span
                  class={['phone-camera', `phone-camera--${device.camera}`]}
                  aria-hidden="true"
                />
                <iframe
                  ref={page.frame}
                  class="phone-screen"
                  title="公众号文章手机预览"
                  width={device.width}
                  height={device.height}
                  sandbox="allow-same-origin"
                  srcdoc={previewDocument}
                  onLoad={page.loaded}
                />
              </div>
            </div>
          </div>
          <p class="preview-hint">标题与正文同步草稿；作者和日期为预览示意。</p>
        </section>
      );
    };
  },
});
