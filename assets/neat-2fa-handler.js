( function () {
	'use strict';

	var config = window.Neat2FAHandler || {};
	var headerName = config.checkoutHeader || 'X-Neat-2FA-Code';
	var pendingCheckoutCode = '';
	var lastCheckoutButton = null;
	var checkoutModalPreviousFocus = null;
	var checkoutModalPreviousOverflow = '';

	function checkoutRequestUrl( input ) {
		if ( 'string' === typeof input ) {
			return input;
		}

		if ( input && 'string' === typeof input.url ) {
			return input.url;
		}

		return '';
	}

	function isCheckoutRequest( input ) {
		var url = checkoutRequestUrl( input );

		try {
			url = decodeURIComponent( url );
		} catch ( error ) {}

		// Covers pretty permalinks, ?rest_route= and the legacy unversioned namespace.
		return /\/wc\/store(?:\/v1)?\/checkout\/?(?:[?&#]|$)/i.test( url );
	}

	function sanitizeCode( value ) {
		return ( value || '' ).replace( /[^0-9]/g, '' );
	}

	function hiddenClassicCodeField() {
		return document.getElementById( 'asw-checkout-code' );
	}

	function hasCheckoutSurface() {
		return !! (
			document.querySelector( '.wp-block-woocommerce-checkout, .wc-block-checkout, form.checkout' ) ||
			document.querySelector( '.wc-block-components-checkout-place-order-button, #place_order, button[name="woocommerce_checkout_place_order"]' )
		);
	}

	function checkoutCode() {
		var field = hiddenClassicCodeField();
		return pendingCheckoutCode || ( field ? sanitizeCode( field.value ) : '' );
	}

	function checkoutButton() {
		return lastCheckoutButton ||
			document.querySelector( '.wc-block-components-checkout-place-order-button' ) ||
			document.querySelector( '.wc-block-checkout__actions_row button' ) ||
			document.querySelector( '#place_order' ) ||
			document.querySelector( 'button[name="woocommerce_checkout_place_order"]' );
	}

	function ensureCheckoutModal() {
		var existing = document.getElementById( 'asw-checkout-modal' );
		if ( existing ) {
			return existing;
		}

		var modal = document.createElement( 'div' );
		modal.className = 'asw-modal asw-modal--checkout';
		modal.id = 'asw-checkout-modal';
		modal.hidden = true;
		modal.innerHTML =
			'<div class="asw-modal__overlay" data-asw-close></div>' +
			'<div class="asw-modal__dialog" role="dialog" aria-modal="true" aria-labelledby="asw-checkout-modal-title">' +
				'<button type="button" class="asw-modal__close" data-asw-close aria-label=""></button>' +
				'<h2 id="asw-checkout-modal-title"></h2>' +
				'<p class="asw-modal__message"></p>' +
				'<p class="asw-modal__notice" aria-live="polite"></p>' +
				'<p class="form-row form-row-wide">' +
					'<label for="asw-checkout-modal-code"></label>' +
					'<input id="asw-checkout-modal-code" class="input-text" type="text" inputmode="numeric" pattern="[0-9 ]*" autocomplete="one-time-code" value="">' +
				'</p>' +
				'<p class="asw-modal__actions">' +
					'<button type="button" class="button asw-checkout-verify"></button>' +
				'</p>' +
			'</div>';

		modal.querySelector( '.asw-modal__close' ).textContent = 'x';
		modal.querySelector( '.asw-modal__close' ).setAttribute( 'aria-label', config.checkoutClose || 'Close' );
		modal.querySelector( 'h2' ).textContent = config.checkoutTitle || 'Confirm email';
		modal.querySelector( '.asw-modal__message' ).textContent = config.checkoutHelp || 'Enter the email code.';
		modal.querySelector( 'label' ).textContent = config.checkoutLabel || 'Code';
		modal.querySelector( '.asw-checkout-verify' ).textContent = config.checkoutVerify || 'Continue';

		document.body.appendChild( modal );
		return modal;
	}

	function openCheckoutModal( message ) {
		var modal = ensureCheckoutModal();
		var notice = modal.querySelector( '.asw-modal__notice' );
		var input = modal.querySelector( '#asw-checkout-modal-code' );

		notice.textContent = message || '';
		input.value = '';
		setCheckoutModalBusy( false );
		if ( modal.hidden ) {
			checkoutModalPreviousFocus = document.activeElement;
			checkoutModalPreviousOverflow = document.body.style.overflow || '';
			document.body.style.overflow = 'hidden';
		}
		modal.hidden = false;
		window.setTimeout( function () {
			input.focus();
		}, 30 );
	}

	function setCheckoutModalBusy( busy ) {
		var modal = document.getElementById( 'asw-checkout-modal' );
		var button = modal ? modal.querySelector( '.asw-checkout-verify' ) : null;
		if ( button ) {
			button.disabled = !! busy;
		}
	}

	function closeCheckoutModal() {
		var modal = document.getElementById( 'asw-checkout-modal' );
		if ( modal ) {
			modal.hidden = true;
			document.body.style.overflow = checkoutModalPreviousOverflow;
			if ( checkoutModalPreviousFocus && checkoutModalPreviousFocus.focus ) {
				checkoutModalPreviousFocus.focus( { preventScroll: true } );
			}
			checkoutModalPreviousFocus = null;
		}
	}

	function continueCheckoutFromModal() {
		var modal = ensureCheckoutModal();
		var input = modal.querySelector( '#asw-checkout-modal-code' );
		var code = sanitizeCode( input.value );
		var hiddenField = hiddenClassicCodeField();

		if ( ! code ) {
			modal.querySelector( '.asw-modal__notice' ).textContent = config.checkoutLabel || 'Code';
			input.focus();
			return;
		}

		pendingCheckoutCode = code;
		if ( hiddenField ) {
			hiddenField.value = code;
		}

		// Keep the modal open while the request runs; the response decides whether it closes.
		setCheckoutModalBusy( true );

		var button = checkoutButton();
		if ( button ) {
			button.click();
		}
	}

	function isNeatCheckoutError( data ) {
		return data && 'string' === typeof data.code && 0 === data.code.indexOf( 'asw_' );
	}

	function handleCheckoutError( code, message ) {
		// A rejected code is never reused: the modal stays open with the message and an empty field.
		pendingCheckoutCode = '';
		var hiddenField = hiddenClassicCodeField();
		if ( hiddenField ) {
			hiddenField.value = '';
		}

		openCheckoutModal( message || '' );
	}

	function maybeOpenModalFromResponse( response ) {
		if ( ! response || response.ok ) {
			return;
		}

		response.clone().json().then( function ( data ) {
			if ( isNeatCheckoutError( data ) ) {
				handleCheckoutError( data.code, data.message );
			} else {
				// Unrelated checkout error (payment, fields): the code was accepted, let the customer fix it.
				closeCheckoutModal();
			}
		} ).catch( function () {
			closeCheckoutModal();
		} );
	}

	function initFetchGuard() {
		if ( ! window.fetch || window.fetch.__neat2faGuard ) {
			return;
		}

		var originalFetch = window.fetch;
		var guardedFetch = function ( input, init ) {
			var isCheckout = isCheckoutRequest( input );
			var code = isCheckout ? checkoutCode() : '';
			var args = arguments;

			if ( isCheckout && code ) {
				var nextInit = Object.assign( {}, init || {} );
				var headers = new Headers( nextInit.headers || ( input && input.headers ) || {} );
				headers.set( headerName, code );
				nextInit.headers = headers;
				args = [ input, nextInit ];
			}

			return originalFetch.apply( this, args ).then( function ( response ) {
				if ( isCheckout ) {
					maybeOpenModalFromResponse( response );
				}

				return response;
			} );
		};

		guardedFetch.__neat2faGuard = true;
		window.fetch = guardedFetch;
	}

	function watchCheckoutButtons() {
		document.addEventListener( 'click', function ( event ) {
			var button = event.target.closest( '.wc-block-components-checkout-place-order-button, .wc-block-checkout__actions_row button, #place_order, button[name="woocommerce_checkout_place_order"]' );
			if ( button ) {
				lastCheckoutButton = button;
			}
		}, true );
	}

	function watchClassicCheckoutErrors() {
		document.addEventListener( 'click', function ( event ) {
			var close = event.target.closest( '[data-asw-close]' );
			if ( close ) {
				closeCheckoutModal();
			}

			var verify = event.target.closest( '.asw-checkout-verify' );
			if ( verify ) {
				continueCheckoutFromModal();
			}
		} );

		document.addEventListener( 'keydown', function ( event ) {
			var modal = document.getElementById( 'asw-checkout-modal' );
			if ( 'Escape' === event.key && modal && ! modal.hidden ) {
				event.preventDefault();
				closeCheckoutModal();
				return;
			}
			if ( 'Tab' === event.key && modal && ! modal.hidden ) {
				var focusable = Array.prototype.slice.call( modal.querySelectorAll( 'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])' ) );
				var first = focusable[ 0 ];
				var last = focusable[ focusable.length - 1 ];
				if ( event.shiftKey && document.activeElement === first ) {
					event.preventDefault();
					last.focus();
				} else if ( ! event.shiftKey && document.activeElement === last ) {
					event.preventDefault();
					first.focus();
				}
			}
			if ( 'Enter' === event.key && event.target && 'asw-checkout-modal-code' === event.target.id ) {
				event.preventDefault();
				continueCheckoutFromModal();
			}
		} );

		if ( window.jQuery ) {
			window.jQuery( document.body ).on( 'checkout_error', function () {
				var marker = document.querySelector( '.woocommerce-NoticeGroup-checkout .asw-checkout-notice, .asw-checkout-notice' );
				if ( marker ) {
					handleCheckoutError( marker.getAttribute( 'data-asw-code' ) || '', marker.textContent.trim() );
				} else {
					closeCheckoutModal();
				}
			} );
		}
	}

	function accountPasswordFieldset() {
		var input = document.querySelector( 'input[name="password_current"], input[name="password_1"], input[name="password_2"]' );
		return input ? input.closest( 'fieldset' ) : null;
	}

	function ensureRecoveryPanel( fieldset ) {
		var form = document.querySelector( 'form.woocommerce-EditAccountForm, form.edit-account' );
		if ( ! form || form.querySelector( '.asw-password-recovery-panel' ) ) {
			return;
		}

		var panel = document.createElement( 'div' );
		panel.className = 'asw-password-recovery-panel';
		panel.innerHTML =
			'<h3></h3>' +
			'<p></p>' +
			'<p><a class="button" href=""></a></p>';

		panel.querySelector( 'h3' ).textContent = config.recoveryTitle || 'Recover password';
		panel.querySelector( 'p' ).textContent = config.recoveryHelp || '';
		panel.querySelector( 'a' ).textContent = config.recoveryLabel || 'Recover password';
		panel.querySelector( 'a' ).href = config.recoveryUrl || '/my-account/lost-password/';
		if ( ! panel.querySelector( 'p' ).textContent ) {
			panel.querySelector( 'p' ).remove();
		}

		if ( fieldset && fieldset.parentNode ) {
			fieldset.parentNode.insertBefore( panel, fieldset );
			return;
		}

		var submit = form.querySelector( 'button[type="submit"], input[type="submit"]' );
		if ( submit && submit.parentNode ) {
			submit.parentNode.insertBefore( panel, submit );
			return;
		}

		form.appendChild( panel );
	}

	function removeAccountPasswordFields() {
		var fieldset = accountPasswordFieldset();
		if ( ! fieldset ) {
			return;
		}

		ensureRecoveryPanel( fieldset );
		fieldset.remove();
	}

	function init() {
		if ( hasCheckoutSurface() ) {
			initFetchGuard();
			watchCheckoutButtons();
			watchClassicCheckoutErrors();
		}

		removeAccountPasswordFields();

		var accountForm = document.querySelector( 'form.woocommerce-EditAccountForm, form.edit-account' );
		if ( accountForm && window.MutationObserver ) {
			new MutationObserver( removeAccountPasswordFields ).observe( accountForm, { childList: true, subtree: true } );
		}
	}

	if ( 'loading' === document.readyState ) {
		document.addEventListener( 'DOMContentLoaded', init );
	} else {
		init();
	}
}() );
