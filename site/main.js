// Progressive enhancements for the static product page. No tracking, no external calls.
(function () {
  document.documentElement.classList.remove('no-js');

  var year = document.getElementById('year');
  if (year) year.textContent = String(new Date().getFullYear());

  var toggle = document.querySelector('.nav-toggle');
  var links = document.getElementById('nav-links');
  if (toggle && links) {
    var setNav = function (open) {
      links.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      toggle.setAttribute('aria-label', open ? 'Close navigation' : 'Toggle navigation');
    };
    toggle.addEventListener('click', function () {
      setNav(!links.classList.contains('open'));
    });
    links.addEventListener('click', function (event) {
      if (event.target && event.target.closest && event.target.closest('a')) setNav(false);
    });
    document.addEventListener('click', function (event) {
      if (!links.classList.contains('open')) return;
      if (links.contains(event.target) || toggle.contains(event.target)) return;
      setNav(false);
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && links.classList.contains('open')) {
        setNav(false);
        toggle.focus();
      }
    });
    window.addEventListener('resize', function () {
      if (window.innerWidth > 940 && links.classList.contains('open')) setNav(false);
    });
  }

  function fallbackCopy(text, done) {
    var area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try {
      document.execCommand('copy');
      done();
    } catch (error) {
      /* clipboard unavailable; leave the label unchanged */
    }
    document.body.removeChild(area);
  }

  document.querySelectorAll('.copy-btn').forEach(function (button) {
    button.addEventListener('click', function () {
      var target = document.getElementById(button.getAttribute('data-copy-target'));
      if (!target) return;
      var label = button.querySelector('.copy-label');
      var done = function () {
        if (!label) return;
        var previous = label.textContent;
        label.textContent = 'Copied';
        button.classList.add('copied');
        window.setTimeout(function () {
          label.textContent = previous;
          button.classList.remove('copied');
        }, 1600);
      };
      var text = target.innerText;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, function () {
          fallbackCopy(text, done);
        });
      } else {
        fallbackCopy(text, done);
      }
    });
  });

  var lightbox = document.getElementById('lightbox');
  if (lightbox && typeof lightbox.showModal === 'function') {
    var image = document.getElementById('lightboxImg');
    var caption = document.getElementById('lightboxCaption');
    var hint = document.getElementById('lightboxHint');
    var scroller = document.getElementById('lightboxScroll');
    var close = lightbox.querySelector('.lightbox-close');
    var triggers = document.querySelectorAll('[data-lightbox-src]');
    var lastTrigger = null;
    var zoomed = false;

    var setZoom = function (on) {
      zoomed = Boolean(on) && Boolean(image);
      lightbox.classList.toggle('is-zoomed', zoomed);
      if (hint) hint.textContent = zoomed ? 'Click the image to fit' : 'Click the image to zoom';
      if (!scroller) return;
      if (zoomed) {
        window.requestAnimationFrame(function () {
          scroller.scrollLeft = Math.max(0, (scroller.scrollWidth - scroller.clientWidth) / 2);
          scroller.scrollTop = Math.max(0, (scroller.scrollHeight - scroller.clientHeight) / 2);
        });
      } else {
        scroller.scrollLeft = 0;
        scroller.scrollTop = 0;
      }
    };

    var finishClose = function () {
      document.documentElement.classList.remove('has-lightbox');
      lightbox.classList.remove('is-zoomed');
      zoomed = false;
      if (hint) hint.textContent = 'Click the image to zoom';
      if (lastTrigger && document.contains(lastTrigger) && typeof lastTrigger.focus === 'function') lastTrigger.focus();
      lastTrigger = null;
    };

    triggers.forEach(function (trigger) {
      trigger.addEventListener('click', function () {
        var source = trigger.getAttribute('data-lightbox-src');
        if (!source || !image) return;
        lastTrigger = trigger;
        image.src = source;
        image.alt = trigger.querySelector('img') ? trigger.querySelector('img').alt : '';
        if (caption) caption.textContent = trigger.getAttribute('data-lightbox-caption') || '';
        setZoom(false);
        document.documentElement.classList.add('has-lightbox');
        lightbox.showModal();
        if (close) close.focus();
      });
    });

    if (close) {
      close.addEventListener('click', function () {
        lightbox.close();
      });
    }
    if (image) {
      image.addEventListener('click', function () {
        setZoom(!zoomed);
      });
    }
    if (scroller) {
      scroller.addEventListener('click', function (event) {
        if (event.target === scroller) {
          lightbox.close();
        }
      });
    }
    lightbox.addEventListener('click', function (event) {
      if (event.target === lightbox) lightbox.close();
    });
    lightbox.addEventListener('close', finishClose);
  }
})();
